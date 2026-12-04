import { useEffect, useMemo, useState } from 'react';
import { App as AntApp, AutoComplete, Button, Form, Input, InputNumber, Modal, Select, Space, Switch, Typography } from 'antd';
import type { ReactNode } from 'react';
import type { FieldExtension } from '@one/core';
import { useCreateSku, useGs1Bind, useLocations, useNextNumber, usePackagingSet, useProducts, useProfileSnapshot, useUpdateSku } from '../api/hooks';
import { ApiError } from '../api/client';
import type { Location, Sku, SkuPackage } from '../api/client';
import { filledCode, useSeededField } from './use-seeded-code';
import PackageLadder, { BASE_UNIT_PRESETS, ladderToPackages, packagesToLadder } from './package-ladder';
import { fmtPrice, fmtUnitWithPackages } from '../lib/format';

/**
 * 货品编辑。新建和编辑同一份，按填写顺序分段，不再把说明写进每个标签：
 * 身份 → 规格款（决定单位跟谁）→ 计量 → 扫码和库存 → 价格 → 扩展字段。
 *
 * 编辑态 skuCode 留在禁用的「SKU 编码」输入里，单据和库存按它引用，不能改。
 * 扩展字段整体替换，打开时按 extData 回填，看到的是改后结果。
 * 没选规格款不下发挂靠。挂了的不能取消挂靠。
 * 挂了规格款默认跟随它的单位和包装；「单独设置」才改这一条。关掉开关恢复跟随。
 */
export default function SkuFormModal({
  open,
  onClose,
  sku,
}: {
  open: boolean;
  onClose: () => void;
  /** 传入 = 编辑该 SKU；不传 = 新建 */
  sku?: Sku | null;
}) {
  const { message } = AntApp.useApp();
  const [form] = Form.useForm();
  const snapshot = useProfileSnapshot();
  const serialOn = snapshot.data?.modules['module.serial']?.enabled === true;
  const priceOn = snapshot.data?.modules['module.price']?.enabled === true;
  const gs1On = snapshot.data?.modules['module.gs1']?.enabled === true;
  const packagingOn = snapshot.data?.modules['module.packaging']?.enabled === true;
  const putawayOn = snapshot.data?.modules['module.putaway']?.enabled === true;
  const { data: locations } = useLocations();
  const locationOptions = ((Array.isArray(locations) ? locations : []) as Location[]).map((row) => ({
    value: row.locationCode,
    label: row.name ? `${row.locationCode} · ${row.name}` : row.locationCode,
  }));
  const bindGtin = useGs1Bind();
  const setPack = usePackagingSet();
  const [gtinText, setGtinText] = useState('');
  const [qtyPerCode, setQtyPerCode] = useState(1);
  const [extraGtins, setExtraGtins] = useState<{ gtin: string; qtyPerCode: number }[]>([]);
  const [packDrafts, setPackDrafts] = useState<PackDraft[]>([]);
  const create = useCreateSku();
  const update = useUpdateSku();
  const editing = sku != null;

  // 商品选择器只列启用档（停用商品不允许新挂 / 改挂）；skuSeed 用来认出「编码框还是系统建议值」
  const products = useProducts();
  const skuSeed = useNextNumber(open && !editing ? 'sku' : null);
  const productCode = Form.useWatch('productCode', form) as string | undefined;
  const variantAttrs = (Form.useWatch('variantAttrs', form) ?? {}) as Record<string, string | undefined>;
  // 编码框的实时值：留空时把服务端会生成的编码预告出来（codeHint 要用）
  const codeValue = Form.useWatch('skuCode', form) as string | undefined;
  // 基本单位实时值：包装换算的分母，提示文案跟着变
  const unitValue = (Form.useWatch('unit', form) as string | undefined)?.trim();
  const costValue = Form.useWatch('costPrice', form) as number | undefined;
  const saleValue = Form.useWatch('salePrice', form) as number | undefined;
  // 阶梯实时值：useWatch 首帧是 undefined（订阅在后），编辑态先拿回填值兜底，避免码输入框晚一拍出现
  const watchedSteps = Form.useWatch('packSteps') as { unit?: string }[] | undefined | null;
  const packSteps = watchedSteps ?? (editing ? packagesToLadder(sku.packages) : undefined);
  const specDims = (products.data ?? []).find((p) => p.productCode === productCode)?.specDims ?? [];
  // 单位/包装继承：挂了商品的 SKU 默认跟随商品默认值，「单独设置」开关才露出编辑
  const [ownUnits, setOwnUnits] = useState(false);
  const editingOwn = editing && (sku.unitInherited === false || sku.packagesInherited === false);
  const inheritable = Boolean(editing ? sku.productCode : productCode);
  // 继承态展示的商品默认值：商品清单（启用档）里找；编辑态商品已停用时用 SKU 的解析值兜底
  const attachedDefaults = useMemo(() => {
    const code = editing ? sku?.productCode : productCode;
    if (!code) return null;
    const hit = (products.data ?? []).find((row) => row.productCode === code);
    if (hit) return hit.unit || hit.packages?.length ? { unit: hit.unit, packages: hit.packages ?? null } : null;
    return editing && (sku?.unit || sku?.packages?.length)
      ? { unit: sku!.unit, packages: sku!.packages ?? null }
      : null;
  }, [products.data, editing, sku, productCode]);
  // 包装条码（箱码）挂在 SKU 上，与「跟随/单独设置」无关：跟随态也能给继承的包装配码。
  // 可配码的包装单位 = 单独设置的阶梯实时值，或跟随态的生效包装（编辑取解析值、新建取商品默认）
  const barcodeUnits = (!inheritable || ownUnits
    ? (packSteps ?? []).map((s) => (s?.unit ?? '').toString().trim()).filter(Boolean)
    : (editing
        ? (sku.packages ?? [])
        : (attachedDefaults?.packages ?? [])
      ).map((p) => p.unit)
  ).filter((u, i, arr) => arr.indexOf(u) === i);

  // 扩展字段元数据（visible = false 的不出现：列与输入项同源）
  const extensions = useMemo(
    () => (snapshot.data?.schema.entities['sku']?.extensions ?? []).filter((e) => e.visible),
    [snapshot.data],
  );

  /**
   * 回填 effect 的依赖用「内容签名」而不是 extensions 数组本身。
   * 编码/商品/规格三个 useWatch 会让父组件在每次敲键时重渲染，快照查询（或测试里的 mock）
   * 逐渲染给新数组的话，effect 就跟着反复 resetFields —— 用户刚敲进编码框的字符会被清掉。
   * 签名相同不重跑；profile 快照晚到（签名真的变了）仍会补填一次扩展字段。
   */
  const extSignature = extensions.map((e) => `${e.key}:${e.type}:${e.visible}`).join('|');

  const productOptions = useMemo(() => {
    const rows = (products.data ?? []).map((p) => ({
      value: p.productCode,
      label:
        p.specDims.length > 0
          ? `${p.productCode} · ${p.name}（${p.specDims.map((d) => d.name).join('×')}）`
          : `${p.productCode} · ${p.name}`,
    }));
    // 编辑态挂在已停用商品下：清单里没有它，补一项免得选择器显示成裸编码
    if (editing && sku.productCode && !rows.some((r) => r.value === sku.productCode)) {
      rows.push({ value: sku.productCode, label: `${sku.productCode}（已停用）` });
    }
    return rows;
  }, [products.data, editing, sku]);

  useEffect(() => {
    setGtinText('');
    setQtyPerCode(1);
    setExtraGtins([]);
  }, [open, sku?.id]);

  const packSignature = !sku
    ? ''
    : [
        sku.id,
        (sku.packages ?? []).map((pkg) => `${pkg.unit}:${pkg.ratio}`).join(','),
        (sku.packLevels ?? [])
          .map((level) =>
            [
              level.name,
              level.qtyPerLevel,
              level.barcode ?? '',
              level.lengthMm ?? '',
              level.widthMm ?? '',
              level.heightMm ?? '',
              level.weightG ?? '',
            ].join(':'),
          )
          .join(','),
      ].join('|');

  useEffect(() => {
    if (!open || !sku) {
      setPackDrafts([]);
      return;
    }
    const saved = new Map((sku.packLevels ?? []).map((level) => [level.name, level]));
    setPackDrafts(
      (sku.packages ?? []).map((pkg) => {
        const level = saved.get(pkg.unit);
        return {
          name: pkg.unit,
          qtyPerLevel: pkg.ratio,
          barcode: level?.barcode ?? '',
          lengthMm: level?.lengthMm ?? null,
          widthMm: level?.widthMm ?? null,
          heightMm: level?.heightMm ?? null,
          weightG: level?.weightG ?? null,
        };
      }),
    );
  }, [open, packSignature]);

  const savePack = (clear: boolean) => {
    if (!sku) return;
    setPack.mutate(
      {
        skuCode: sku.skuCode,
        levels: clear
          ? []
          : packDrafts.map((row) => ({
              name: row.name,
              qtyPerLevel: row.qtyPerLevel,
              barcode: row.barcode.trim() || null,
              l: row.lengthMm,
              w: row.widthMm,
              h: row.heightMm,
              weight: row.weightG,
            })),
      },
      {
        onSuccess: () => message.success(clear ? '包装尺寸已清空' : '包装尺寸已登记'),
        onError: (err) => message.error(err instanceof ApiError ? err.message : '登记失败'),
      },
    );
  };

  const patchPack = (name: string, patch: Partial<PackDraft>) => {
    setPackDrafts((prev) => prev.map((row) => (row.name === name ? { ...row, ...patch } : row)));
  };

  const listedGtins = useMemo(() => {
    const base = sku?.gtins ?? [];
    const seen = new Set(base.map((row) => row.gtin));
    return [...base, ...extraGtins.filter((row) => !seen.has(row.gtin))];
  }, [sku?.gtins, extraGtins]);

  const registerGtin = () => {
    if (!editing || !sku) return;
    const gtin = gtinText.trim();
    if (!gtin) {
      message.warning('先填写 GTIN');
      return;
    }
    bindGtin.mutate(
      { skuCode: sku.skuCode, gtin, qtyPerCode },
      {
        onSuccess: (saved) => {
          setExtraGtins((prev) => [...prev, { gtin: saved.gtin, qtyPerCode: saved.qtyPerCode }]);
          setGtinText('');
          setQtyPerCode(1);
          message.success(`${saved.gtin} 已登记`);
        },
        onError: (err) => message.error(err instanceof ApiError ? err.message : '登记失败'),
      },
    );
  };

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    setOwnUnits(Boolean(editingOwn));
    if (!sku) return;
    // 回填：扩展字段按声明类型转成控件值（json 序列化回文本框）。
    // 单位/包装只有「自己单独设置过 / 独立 SKU」才回填编辑器；继承态保持空（不下发 = 跟随商品）
    const values: Record<string, unknown> = {
      skuCode: sku.skuCode,
      name: sku.name,
      barcode: sku.barcode ?? undefined,
      reorderPoint: sku.reorderPoint > 0 ? sku.reorderPoint : undefined,
      ...(editingOwn || !sku.productCode
        ? {
            ...(sku.unit ? { unit: sku.unit } : {}),
            packSteps: packagesToLadder(sku.packages),
          }
        : {}),
      ...(sku.productCode ? { productCode: sku.productCode } : {}),
      ...(sku.variantAttrs ? { variantAttrs: { ...sku.variantAttrs } } : {}),
      ...(sku.packageBarcodes ? { packageBarcodes: { ...sku.packageBarcodes } } : {}),
      ...(serialOn ? { serialTracked: sku.serialTracked === true } : {}),
      ...(priceOn ? { costPrice: sku.costPrice, salePrice: sku.salePrice } : {}),
      ...(putawayOn && sku.putawayLocationCode ? { putawayLocationCode: sku.putawayLocationCode } : {}),
    };
    for (const ext of extensions) {
      const v = sku.extData[ext.key];
      if (v === undefined || v === null) continue;
      values[ext.key] = ext.type === 'json' ? JSON.stringify(v) : v;
    }
    form.setFieldsValue(values);
  }, [open, sku, form, extSignature, serialOn, priceOn, putawayOn, editingOwn]);

  useSeededField(form, 'skuCode', open && !editing ? 'sku' : null);

  /**
   * 换到带维度的商品：编码框若还是系统建议值就清空，交给服务端按「商品码-取值」生成
   * （T-SHIRT + 红/S → T-SHIRT-红-S）。手改过的编码不动。
   */
  const onProductChange = (next: string | undefined) => {
    if (editing) return;
    const dims = (products.data ?? []).find((p) => p.productCode === next)?.specDims ?? [];
    if (dims.length === 0) return;
    const current = filledCode(form.getFieldValue('skuCode'));
    if (current && current === skuSeed.data?.value) form.setFieldValue('skuCode', '');
  };

  const submit = async (values: Record<string, unknown>) => {
    // 收集扩展字段值：空值跳过；json 类型提交前 parse
    const extData: Record<string, unknown> = {};
    for (const ext of extensions) {
      const v = values[ext.key];
      if (v === undefined || v === null || v === '') continue;
      if (ext.type === 'json') {
        try {
          extData[ext.key] = JSON.parse(v as string);
        } catch {
          message.error(`「${ext.label}」不是合法的 JSON`);
          return;
        }
      } else {
        extData[ext.key] = v;
      }
    }
    const barcode = (values.barcode as string | undefined)?.trim();
    const unit = (values.unit as string | undefined)?.trim();
    // 包装阶梯 → 对基本单位的换算清单（没填基本单位、重名、比例非正都拦在提交前，服务端同样会拒）
    let packages: SkuPackage[];
    try {
      packages = ladderToPackages(values.packSteps as { unit: string; n: number }[] | undefined, unit ?? '');
    } catch (e) {
      message.error(e instanceof Error ? e.message : String(e));
      return;
    }
    // 单位/包装的下发形态（按继承语境分三种）：
    //  - 独立 SKU / 单独设置开着：显式传（unit 空串 = 清空，packages 整体替换）
    //  - 挂着商品且跟随（开关关着）：此前单独设置过 → 传 unit:'' + packages:[] 恢复继承；一直跟随 → 不传
    //  - 新建挂着商品且跟随：不传 = 继承商品默认
    const unitPayload: Record<string, unknown> = !inheritable
      ? {
          unit: unit ?? '',
          ...(packages.length > 0 || (sku?.packages?.length ?? 0) > 0 ? { packages } : {}),
        }
      : ownUnits
        ? { unit: unit ?? '', packages }
        : editingOwn
          ? { unit: '', packages: [] }
          : {};
    const reorderPoint =
      typeof values.reorderPoint === 'number' && values.reorderPoint >= 0 ? values.reorderPoint : 0;
    const putawayLocationCode = typeof values.putawayLocationCode === 'string' ? values.putawayLocationCode.trim() : '';
    const putawayForUpdate = putawayOn ? { putawayLocationCode: putawayLocationCode || null } : {};
    const putawayForCreate = putawayOn && putawayLocationCode ? { putawayLocationCode } : {};
    // 空着的价格：新建不传（不标价）；编辑传 null（清空）。模块关着整段都不下发。
    const pricePayload = priceOn
      ? editing
        ? { costPrice: readPrice(values.costPrice), salePrice: readPrice(values.salePrice) }
        : {
            ...(readPrice(values.costPrice) !== null ? { costPrice: readPrice(values.costPrice) } : {}),
            ...(readPrice(values.salePrice) !== null ? { salePrice: readPrice(values.salePrice) } : {}),
          }
      : {};
    // 包装条码（箱码）：只收非空值；只认当前界面上还存在的包装单位（阶梯里删掉的行，
    // 留在表单值里的孤儿键一并丢弃——服务端也会拒不对齐的键）
    const barcodeUnitsSet = new Set(barcodeUnits);
    const packageBarcodes: Record<string, string> = {};
    for (const [unit, value] of Object.entries((values.packageBarcodes ?? {}) as Record<string, unknown>)) {
      const code = typeof value === 'string' ? value.trim() : '';
      if (!code || !barcodeUnitsSet.has(unit)) continue;
      packageBarcodes[unit] = code;
    }
    // 挂商品：按维度顺序重建组合（无维度商品不带 variantAttrs，带了服务端会拒）
    const picked = values.productCode as string | undefined;
    const attachment = picked
      ? {
          productCode: picked,
          ...(specDims.length > 0
            ? {
                variantAttrs: Object.fromEntries(
                  specDims.map((d) => [d.name, (values.variantAttrs as Record<string, string>)?.[d.name] ?? '']),
                ),
              }
            : {}),
        }
      : {};
    try {
      if (editing) {
        await update.mutateAsync({
          skuCode: sku.skuCode,
          body: {
            name: values.name as string,
            // 空条码不下发（wms.sku.update 不接受清空语义，传空串会被拒）
            ...(barcode ? { barcode } : {}),
            reorderPoint,
            ...unitPayload,
            // 箱码是 SKU 自己的（同款不同规格码不同），跟继承无关：整体替换，空对象 = 清空
            ...(Object.keys((sku?.packageBarcodes ?? {})).length > 0 || Object.keys(packageBarcodes).length > 0
              ? { packageBarcodes }
              : {}),
            ...(serialOn ? { serialTracked: values.serialTracked === true } : {}),
            ...pricePayload,
            ...putawayForUpdate,
            ...attachment,
            extData,
          },
        });
        message.success(`货品 ${sku.skuCode} 已更新`);
      } else {
        const skuCode = filledCode(values.skuCode);
        // 新建：单独设置开着才下发单位/包装；跟随态不传 = 继承商品默认
        const ownCreate = !inheritable || ownUnits;
        const created = await create.mutateAsync({
          ...(skuCode ? { skuCode } : {}),
          name: values.name as string,
          barcode: barcode || undefined,
          reorderPoint: reorderPoint > 0 ? reorderPoint : undefined,
          ...(ownCreate && unit ? { unit } : {}),
          ...(ownCreate && packages.length > 0 ? { packages } : {}),
          ...(Object.keys(packageBarcodes).length > 0 ? { packageBarcodes } : {}),
          ...(serialOn && values.serialTracked === true ? { serialTracked: true } : {}),
          ...pricePayload,
          ...putawayForCreate,
          ...attachment,
          extData: Object.keys(extData).length ? extData : undefined,
        });
        message.success(`货品 ${created.skuCode} 已创建`);
      }
      onClose();
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : `${editing ? '保存' : '创建'}失败：${String(e)}`);
    }
  };

  // 挂规格且编码留空时，把服务端会生成的编码预告出来（与 wms.sku.create 的默认编码同式）
  const codeHint =
    !editing && productCode && specDims.length > 0 && !filledCode(codeValue)
      ? `留空自动生成「${productCode}-${specDims.map((d) => variantAttrs[d.name] || '？').join('-')}」`
      : '已填入建议编号，可以改。留空则按编号规则生成。';

  const margin =
    priceOn && typeof costValue === 'number' && typeof saleValue === 'number'
      ? Math.round((saleValue - costValue) * 10000) / 10000
      : null;

  return (
    <Modal
      title={editing ? `编辑货品 · ${sku.skuCode}` : '新建货品'}
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText={editing ? '保存' : '创建'}
      confirmLoading={editing ? update.isPending : create.isPending}
      width={760}
      destroyOnHidden
      styles={{ body: { maxHeight: 'calc(100vh - 220px)', overflowY: 'auto', paddingTop: 8 } }}
    >
      <Form form={form} className="sku-editor" layout="vertical" onFinish={submit}>
        <EditorSection title="身份" hint="库存和单据都认这个编码">
          <div className="sku-editor-grid">
            <Form.Item
              name="skuCode"
              label="SKU 编码"
              extra={editing ? '已经用于单据和库存，不能改' : codeHint}
            >
              <Input
                className={editing ? 'sku-editor-code' : undefined}
                placeholder="如 A-1001，全库唯一"
                disabled={editing}
              />
            </Form.Item>
            <Form.Item name="name" label="名称" rules={[{ required: true, message: '请输入名称' }]}>
              <Input placeholder="如 圆领T恤" />
            </Form.Item>
          </div>
        </EditorSection>

        <EditorSection title="规格款" hint="没有颜色尺码就留空，这是一条独立货品">
          <Form.Item
            name="productCode"
            label="所属规格款"
            extra={
              editing && sku.productCode ? '不能取消挂靠。换到别的规格款要重选每一项规格。' : undefined
            }
          >
            <Select
              allowClear={!editing || !sku.productCode}
              showSearch
              optionFilterProp="label"
              placeholder="不挂就是独立货品"
              options={productOptions}
              onChange={onProductChange}
            />
          </Form.Item>
          {specDims.length > 0 ? (
            <div className="sku-editor-grid">
              {specDims.map((dim) => (
                <Form.Item
                  key={dim.name}
                  name={['variantAttrs', dim.name]}
                  label={dim.name}
                  rules={[{ required: true, message: `请选择${dim.name}` }]}
                >
                  <Select placeholder={`选择${dim.name}`} options={dim.values.map((v) => ({ value: v, label: v }))} />
                </Form.Item>
              ))}
            </div>
          ) : null}
        </EditorSection>

        <EditorSection title="计量" hint="开单可以按箱或包录，库存仍按基本单位记">
          {inheritable ? (
            <div className="sku-editor-inherit">
              <div>
                {ownUnits ? (
                  <Typography.Text>这一条单独设置，不跟随规格款</Typography.Text>
                ) : (
                  <Typography.Text>
                    {`跟随商品默认：${
                      attachedDefaults
                        ? fmtUnitWithPackages(attachedDefaults.unit, attachedDefaults.packages)
                        : '未设置'
                    }`}
                  </Typography.Text>
                )}
                <div className="sku-editor-section-hint">
                  {ownUnits ? '关掉右侧开关就恢复跟随规格款' : '要改默认值，去规格款上改，这一款一起变'}
                </div>
              </div>
              <Space size={8}>
                <span className="sku-editor-section-hint">单独设置</span>
                <Switch size="small" checked={ownUnits} onChange={setOwnUnits} aria-label="单独设置单位与包装" />
              </Space>
            </div>
          ) : null}
          {!inheritable || ownUnits ? (
            <>
              <Form.Item name="unit" label="基本单位" extra="库存、单据和标签按它记，如 瓶、件、kg">
                <AutoComplete
                  placeholder="如 瓶"
                  style={{ width: 240 }}
                  options={BASE_UNIT_PRESETS.map((u) => ({ value: u }))}
                />
              </Form.Item>
              <Form.Item
                label="包装换算"
                extra={
                  unitValue
                    ? `从大到小填「1 箱 = 4 包」。最后一级折成「${unitValue}」。已开的单据不改。`
                    : '先填基本单位，才能定义包装单位'
                }
              >
                <PackageLadder name="packSteps" baseUnit={unitValue ?? ''} />
              </Form.Item>
            </>
          ) : null}
          {barcodeUnits.length > 0 ? (
            <Form.Item
              label="包装条码"
              extra="扫到这个码就按对应包装录入。同款不同规格的箱码不同，所以写在这一条上。"
            >
              <Space direction="vertical" size={8} style={{ display: 'flex' }}>
                {barcodeUnits.map((unit) => (
                  <Space key={unit} size={8} align="baseline">
                    <Typography.Text style={{ display: 'inline-block', minWidth: 48 }}>{unit}</Typography.Text>
                    <Form.Item name={['packageBarcodes', unit]} noStyle>
                      <Input placeholder="扫入或填写，可空" style={{ width: 280 }} />
                    </Form.Item>
                  </Space>
                ))}
              </Space>
            </Form.Item>
          ) : null}
          {packagingOn ? (
            <div>
              <Typography.Text>包装尺寸</Typography.Text>
              <div className="sku-editor-section-hint">
                尺寸按已保存的包装换算登记。改了换算要先保存商品。长宽高是毫米，毛重是克。关掉模块后，已登记的尺寸还在。
              </div>
              {!editing || !sku ? (
                <Typography.Text type="secondary">先保存商品</Typography.Text>
              ) : (sku.packages ?? []).length === 0 ? (
                <Typography.Text type="secondary">先在计量里写好包装换算，再登记尺寸。</Typography.Text>
              ) : (
                <Space direction="vertical" size={8} style={{ display: 'flex', marginTop: 8 }}>
                  {packDrafts.map((row) => (
                    <Space key={row.name} size={8} wrap align="baseline">
                      <Typography.Text style={{ display: 'inline-block', minWidth: 72 }}>
                        {row.name} = {row.qtyPerLevel}
                        {sku.unit ? ` ${sku.unit}` : ''}
                      </Typography.Text>
                      <Input
                        aria-label={`${row.name}条码`}
                        value={row.barcode}
                        placeholder="条码，可空"
                        style={{ width: 140 }}
                        onChange={(event) => patchPack(row.name, { barcode: event.target.value })}
                        onKeyDown={blockEnter}
                      />
                      <InputNumber
                        aria-label={`${row.name}长`}
                        value={row.lengthMm}
                        min={1}
                        precision={0}
                        placeholder="长"
                        style={{ width: 88 }}
                        onChange={(value) => patchPack(row.name, { lengthMm: typeof value === 'number' ? value : null })}
                        onKeyDown={blockEnter}
                      />
                      <InputNumber
                        aria-label={`${row.name}宽`}
                        value={row.widthMm}
                        min={1}
                        precision={0}
                        placeholder="宽"
                        style={{ width: 88 }}
                        onChange={(value) => patchPack(row.name, { widthMm: typeof value === 'number' ? value : null })}
                        onKeyDown={blockEnter}
                      />
                      <InputNumber
                        aria-label={`${row.name}高`}
                        value={row.heightMm}
                        min={1}
                        precision={0}
                        placeholder="高"
                        style={{ width: 88 }}
                        onChange={(value) => patchPack(row.name, { heightMm: typeof value === 'number' ? value : null })}
                        onKeyDown={blockEnter}
                      />
                      <InputNumber
                        aria-label={`${row.name}毛重`}
                        value={row.weightG}
                        min={1}
                        precision={0}
                        placeholder="克"
                        style={{ width: 96 }}
                        onChange={(value) => patchPack(row.name, { weightG: typeof value === 'number' ? value : null })}
                        onKeyDown={blockEnter}
                      />
                    </Space>
                  ))}
                  <Space>
                    <Button htmlType="button" loading={setPack.isPending} onClick={() => savePack(false)}>
                      {(sku.packLevels ?? []).length > 0 ? '保存包装尺寸' : '登记'}
                    </Button>
                    {(sku.packLevels ?? []).length > 0 ? (
                      <Button htmlType="button" onClick={() => savePack(true)}>
                        清空
                      </Button>
                    ) : null}
                  </Space>
                </Space>
              )}
            </div>
          ) : null}
        </EditorSection>

        <EditorSection title="扫码和库存">
          <div className="sku-editor-grid">
            <Form.Item
              name="barcode"
              label="条码"
              extra={editing ? '同库唯一。留空不会清掉已有条码。' : '同库唯一，可以用扫码枪扫入。'}
            >
              <Input placeholder="如 6901234567892" />
            </Form.Item>
            <Form.Item name="reorderPoint" label="安全库存" extra="可用量低于它就预警。留空或 0 表示不预警。">
              <InputNumber style={{ width: '100%' }} min={0} precision={0} placeholder="如 50" />
            </Form.Item>
            {putawayOn ? (
              <Form.Item
                name="putawayLocationCode"
                label="固定上架库位"
                extra="定向上架打开后，固定库位规则优先上到这里。留空表示不指定。"
              >
                <Select
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder="不指定"
                  options={locationOptions}
                />
              </Form.Item>
            ) : null}
            {serialOn ? (
              <Form.Item
                className="sku-editor-span"
                name="serialTracked"
                label="按序列号管理"
                valuePropName="checked"
                extra="一件一个号。已经有库存的不能再打开。"
              >
                <Switch />
              </Form.Item>
            ) : null}
            {gs1On ? (
              <div className="sku-editor-span">
                <Typography.Text>GTIN</Typography.Text>
                <div className="sku-editor-section-hint">扫到这个码时按每码件数折成基本单位。关掉模块后，已登记的码还在。</div>
                {!editing ? (
                  <Typography.Text type="secondary">先保存商品，再登记 GTIN。</Typography.Text>
                ) : (
                  <>
                    {listedGtins.length === 0 ? (
                      <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
                        还没有登记的码。
                      </Typography.Paragraph>
                    ) : (
                      <ul style={{ margin: '8px 0', paddingLeft: 18 }}>
                        {listedGtins.map((row) => (
                          <li key={row.gtin}>
                            <Typography.Text code>{row.gtin}</Typography.Text>
                            {` · 每码 ${row.qtyPerCode}`}
                          </li>
                        ))}
                      </ul>
                    )}
                    <Space wrap>
                      <Input
                        value={gtinText}
                        placeholder="8、12、13 或 14 位"
                        style={{ width: 220 }}
                        onChange={(event) => setGtinText(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key !== 'Enter') return;
                          event.preventDefault();
                          registerGtin();
                        }}
                      />
                      <InputNumber
                        min={0.001}
                        value={qtyPerCode}
                        addonBefore="每码件数"
                        onChange={(value) => setQtyPerCode(typeof value === 'number' ? value : 1)}
                        onKeyDown={(event) => {
                          if (event.key !== 'Enter') return;
                          event.preventDefault();
                          registerGtin();
                        }}
                      />
                      <Button htmlType="button" loading={bindGtin.isPending} onClick={registerGtin}>
                        登记
                      </Button>
                    </Space>
                  </>
                )}
              </div>
            ) : null}
          </div>
        </EditorSection>

        {priceOn ? (
          <EditorSection title="价格" hint="按基本单位。入库默认带成本价，出库默认带售价">
            <div className="sku-editor-grid">
              <Form.Item name="costPrice" label="成本价">
                <InputNumber style={{ width: '100%' }} min={0} max={1_000_000_000} precision={4} placeholder="如 1.25" />
              </Form.Item>
              <Form.Item name="salePrice" label="售价">
                <InputNumber style={{ width: '100%' }} min={0} max={1_000_000_000} precision={4} placeholder="如 2.5" />
              </Form.Item>
            </div>
            {margin !== null ? (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                参考毛利 {fmtPrice(margin)}（售价 − 成本价）
              </Typography.Text>
            ) : null}
          </EditorSection>
        ) : null}

        {extensions.length > 0 ? (
          <EditorSection title="其他" hint="这里的字段由配置决定，隐藏的不会出现">
            <div className="sku-editor-grid">
              {extensions.map((ext) => (
                <Form.Item
                  key={ext.key}
                  className={ext.type === 'json' ? 'sku-editor-span' : undefined}
                  name={ext.key}
                  label={ext.label}
                  valuePropName={ext.type === 'boolean' ? 'checked' : 'value'}
                >
                  {fieldControl(ext)}
                </Form.Item>
              ))}
            </div>
          </EditorSection>
        ) : null}
      </Form>
    </Modal>
  );
}

function EditorSection({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="sku-editor-section">
      <div className="sku-editor-section-title">
        <span>{title}</span>
        {hint ? <span className="sku-editor-section-hint">{hint}</span> : null}
      </div>
      {children}
    </section>
  );
}

interface PackDraft {
  name: string;
  qtyPerLevel: number;
  barcode: string;
  lengthMm: number | null;
  widthMm: number | null;
  heightMm: number | null;
  weightG: number | null;
}

function blockEnter(event: { key: string; preventDefault: () => void }): void {
  if (event.key === 'Enter') event.preventDefault();
}

function readPrice(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** type → 控件映射（v1：date 用纯文本输入，不引日期库） */
function fieldControl(ext: FieldExtension) {
  switch (ext.type) {
    case 'number':
      return <InputNumber style={{ width: '100%' }} />;
    case 'boolean':
      return <Switch />;
    case 'json':
      return <Input.TextArea rows={2} placeholder='JSON 内容，如 {"shelf": "A-01"}' />;
    default: // string / date
      return <Input placeholder={ext.type === 'date' ? '如 2026-12-31' : undefined} />;
  }
}
