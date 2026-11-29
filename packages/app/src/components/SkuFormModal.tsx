import { useEffect, useMemo, useState } from 'react';
import { App as AntApp, AutoComplete, Form, Input, InputNumber, Modal, Select, Space, Switch, Typography } from 'antd';
import type { FieldExtension } from '@one/core';
import { useCreateSku, useNextNumber, useProducts, useProfileSnapshot, useUpdateSku } from '../api/hooks';
import { ApiError } from '../api/client';
import type { Sku, SkuPackage } from '../api/client';
import { filledCode, useSeededField } from './use-seeded-code';
import PackageLadder, { BASE_UNIT_PRESETS, ladderToPackages, packagesToLadder } from './package-ladder';
import { fmtUnitWithPackages } from '../lib/format';

/**
 * SKU 表单（动态表单，Profile 消费闭环的输入侧）——新建 / 编辑同一份：
 * 固定字段（编码/名称/所属商品+规格/条码/单位与包装/安全库存）+ 可见扩展字段按 type 映射控件，
 * 隐藏字段连输入项都不出现（软删除的界面投影）。
 *
 * 编辑态（传入 sku）：skuCode 是业务键禁用（历史单据/流水按它引用）；
 * 扩展字段整体替换（wms.sku.update 语义），所以未填的扩展字段会被清掉——
 * 打开时按 sku.extData 回填，用户看到的是「改后结果」而不是「差异」。
 *
 * 多规格：选了商品才出现规格组合下拉（维度来自商品的 specDims）；没选商品
 * 就一个字段都不下发（工具语义「两者都不传 = 不挂 / 不改挂」，不能取消挂靠）。
 *
 * 单位与包装：挂在商品下的 SKU 默认继承商品的默认值（只读展示，改去商品上改），
 * 打开「单独设置」才露出编辑——阶梯式录入（1 箱 = 4 包，系统累乘）。
 * 关掉开关 = 恢复跟随商品（清掉自己单独设置过的值）。独立 SKU 没有可继承的
 * 来源，直接编辑。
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
    };
    for (const ext of extensions) {
      const v = sku.extData[ext.key];
      if (v === undefined || v === null) continue;
      values[ext.key] = ext.type === 'json' ? JSON.stringify(v) : v;
    }
    form.setFieldsValue(values);
  }, [open, sku, form, extSignature, serialOn, editingOwn]);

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
            ...attachment,
            extData,
          },
        });
        message.success(`SKU ${sku.skuCode} 已更新`);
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
          ...attachment,
          extData: Object.keys(extData).length ? extData : undefined,
        });
        message.success(`SKU ${created.skuCode} 已创建`);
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

  return (
    <Modal
      title={editing ? `编辑 SKU · ${sku.skuCode}` : '新建 SKU'}
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText={editing ? '保存' : '创建'}
      confirmLoading={editing ? update.isPending : create.isPending}
      width={600}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" onFinish={submit}>
        <Form.Item name="skuCode" label="SKU 编码" extra={editing ? undefined : codeHint}>
          <Input placeholder="如 A-1001（全库唯一）" disabled={editing} />
        </Form.Item>
        <Form.Item name="name" label="名称" rules={[{ required: true, message: '请输入名称' }]}>
          <Input />
        </Form.Item>
        <Form.Item
          name="productCode"
          label="所属商品（可选，多规格：同一商品下按规格分成多个 SKU）"
          extra={
            editing && sku.productCode
              ? '已挂的商品不能取消挂靠；换到别的商品要重新选规格组合'
              : undefined
          }
        >
          <Select
            allowClear={!editing || !sku.productCode}
            showSearch
            optionFilterProp="label"
            placeholder="不挂 = 独立 SKU"
            options={productOptions}
            onChange={onProductChange}
          />
        </Form.Item>
        {specDims.map((dim) => (
          <Form.Item
            key={dim.name}
            name={['variantAttrs', dim.name]}
            label={`规格 · ${dim.name}`}
            rules={[{ required: true, message: `请选择${dim.name}` }]}
          >
            <Select placeholder={`选择${dim.name}`} options={dim.values.map((v) => ({ value: v, label: v }))} />
          </Form.Item>
        ))}
        {inheritable ? (
          <Form.Item label="单位与包装" style={{ marginBottom: ownUnits ? 0 : 16 }}>
            {ownUnits ? (
              <Space size={8}>
                <Typography.Text type="secondary">不跟随商品默认，本 SKU 单独设置：</Typography.Text>
                <Switch size="small" checked={ownUnits} onChange={setOwnUnits} aria-label="单独设置单位与包装" />
              </Space>
            ) : (
              <Space size={8} wrap>
                <Typography.Text>
                  跟随商品默认：{attachedDefaults ? fmtUnitWithPackages(attachedDefaults.unit, attachedDefaults.packages) : '未设置'}
                </Typography.Text>
                <Switch
                  size="small"
                  checked={ownUnits}
                  onChange={setOwnUnits}
                  aria-label="单独设置单位与包装"
                />
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  要改默认值去商品上改，全部规格一起生效
                </Typography.Text>
              </Space>
            )}
          </Form.Item>
        ) : null}
        {!inheritable || ownUnits ? (
          <>
            <Form.Item
              name="unit"
              label="基本单位（可选，库存与账面按它记，数量显示与打印会跟随，如 kg / 瓶 / 件）"
            >
              <AutoComplete
                placeholder="如 kg（散装称重建议填写）"
                style={{ width: '50%' }}
                options={BASE_UNIT_PRESETS.map((u) => ({ value: u }))}
              />
            </Form.Item>
            <Form.Item
              label="包装换算（可选，开单时可按箱 / 包录入，系统折成基本单位入账）"
              extra={
                unitValue
                  ? `从大到小逐级填「1 箱 = 4 包」，最后一级折成「${unitValue}」，系统累乘。改比例不影响已开的单据。`
                  : '先填基本单位，才能定义包装单位'
              }
              style={{ marginBottom: 16 }}
            >
              <PackageLadder name="packSteps" baseUnit={unitValue ?? ''} />
            </Form.Item>
          </>
        ) : null}
        {barcodeUnits.length > 0 ? (
          <Form.Item
            label="包装条码 / 箱码（可选：开单时扫这个码，直接按对应包装录入）"
            extra="每个包装单位一码（同款不同规格的箱码各不相同，所以设在 SKU 而不是商品上）；全库互不重码。"
            style={{ marginBottom: 16 }}
          >
            <Space direction="vertical" size={4} style={{ display: 'flex' }}>
              {barcodeUnits.map((unit) => (
                <Space key={unit} size={8} align="baseline">
                  <Typography.Text style={{ minWidth: 56 }}>{unit}码</Typography.Text>
                  <Form.Item name={['packageBarcodes', unit]} noStyle>
                    <Input placeholder="扫入或填写，可空" style={{ width: 280 }} />
                  </Form.Item>
                </Space>
              ))}
            </Space>
          </Form.Item>
        ) : null}
        <Form.Item
          name="barcode"
          label={
            editing
              ? '条码（扫码枪识读用；同库唯一，清空不生效）'
              : '条码（可选，扫码枪识读用；同库唯一）'
          }
        >
          <Input placeholder="如 6901234567892（可用扫码枪扫入）" />
        </Form.Item>
        <Form.Item
          name="reorderPoint"
          label={
            editing
              ? '安全库存（可用量低于此值预警；留空/0 = 关闭预警）'
              : '安全库存（可选，可用量低于此值预警；留空 = 不预警）'
          }
        >
          <InputNumber style={{ width: '100%' }} min={0} precision={0} placeholder="如 50" />
        </Form.Item>
        {serialOn ? (
          <Form.Item
            name="serialTracked"
            label="按序列号管理"
            valuePropName="checked"
            extra="一件一个号。已经有库存的商品不能再改成按序列号管理。"
          >
            <Switch />
          </Form.Item>
        ) : null}
        {extensions.map((ext) => (
          <Form.Item key={ext.key} name={ext.key} label={ext.label} valuePropName={ext.type === 'boolean' ? 'checked' : 'value'}>
            {fieldControl(ext)}
          </Form.Item>
        ))}
      </Form>
    </Modal>
  );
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
