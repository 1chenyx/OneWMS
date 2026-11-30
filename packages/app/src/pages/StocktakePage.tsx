import { useEffect, useState } from 'react';
import { PlusOutlined, PrinterOutlined } from '@ant-design/icons';
import {
  App as AntApp,
  Button,
  Card,
  Checkbox,
  Form,
  Input,
  Modal,
  Popconfirm,
  Progress,
  Radio,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  useCancelStocktake,
  useCloseStocktake,
  useCountStocktake,
  useCreateStocktake,
  useLocations,
  useSkus,
  useStocktakeDetail,
  useStocktakes,
} from '../api/hooks';
import { ApiError } from '../api/client';
import type { Gs1ParseResult } from '../api/client';
import { filledCode, useSeededField } from '../components/use-seeded-code';
import type { Stocktake, StocktakeDetail, StocktakeLine } from '../api/client';
import { DocumentPrintHost, StocktakePrintSheet, stocktakePrintTitle } from '../components/print-sheets';
import ScanInput from '../components/ScanInput';
import Gs1FreshModal from '../components/Gs1FreshModal';
import PageHeader from '../components/PageHeader';
import { useClientPagination, monoCell, numCell } from '../components/table-style';
import { fmtQty } from '../lib/format';
import { gs1FillsQuantity, readGs1Scan } from '../lib/gs1-scan';
import { describeQty, findScanTarget, packageHint, parseQtyText } from '../lib/scan';

/**
 * 盘点页（M17）：清单（状态 + 范围 + 进度）→ 新建（范围勾选）→ 明细
 * （逐桶录实盘数，失焦/回车即提交）→ 关单（差异自动收敛为库存调整）。
 * 写操作全走工具总线（wms.stocktake.*）——护栏（范围校验 / 全行已盘 /
 * 状态机）在服务端 handler，UI 只按 code 提示。
 */

const STATE_TAG: Record<string, { color: string; label: string }> = {
  created: { color: 'processing', label: '盘点中' },
  closed: { color: 'green', label: '已关单' },
  canceled: { color: 'default', label: '已取消' },
};

export default function StocktakePage() {
  const pagination = useClientPagination();
  const { message } = AntApp.useApp();
  const { data: rows, isLoading } = useStocktakes();
  const close = useCloseStocktake();
  const cancel = useCancelStocktake();
  const [createOpen, setCreateOpen] = useState(false);
  const [detailNo, setDetailNo] = useState<string | null>(null);
  const [printDoc, setPrintDoc] = useState<StocktakeDetail | null>(null);

  const doClose = async (no: string) => {
    try {
      const r = await close.mutateAsync(no);
      message.success(
        r.adjustedLines > 0
          ? `${no} 已关单：${r.adjustedLines}/${r.totalLines} 行有差异，已调整库存`
          : `${no} 已关单：账实相符，零调整`,
      );
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : `关单失败：${String(e)}`);
    }
  };

  const doCancel = async (no: string) => {
    try {
      await cancel.mutateAsync(no);
      message.success(`${no} 已取消（未调整库存）`);
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : `取消失败：${String(e)}`);
    }
  };

  const columns: ColumnsType<Stocktake> = [
    { title: '盘点单号', dataIndex: 'stocktakeNo', key: 'stocktakeNo', onCell: monoCell },
    {
      title: '状态',
      dataIndex: 'state',
      key: 'state',
      render: (v: string) => (
        <Tag color={STATE_TAG[v]?.color ?? 'default'}>{STATE_TAG[v]?.label ?? v}</Tag>
      ),
    },
    {
      title: '范围',
      key: 'scope',
      render: (_, r) =>
        r.scope === '全场' ? <Tag>全场</Tag> : r.scope.join('，'),
    },
    {
      title: '进度',
      key: 'progress',
      render: (_, r) =>
        r.state === 'created' && r.lineCount > 0 ? (
          <Progress
            percent={Math.round((r.countedCount / r.lineCount) * 100)}
            size="small"
            format={() => `${r.countedCount}/${r.lineCount}`}
          />
        ) : (
          `${r.countedCount}/${r.lineCount}`
        ),
    },
    { title: '备注', dataIndex: 'note', key: 'note', render: (v: string | null) => v ?? '-' },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (v: string) => v.slice(0, 19).replace('T', ' '),
      sorter: (a, b) => a.createdAt.localeCompare(b.createdAt),
    },
    {
      title: '操作',
      key: 'actions',
      render: (_, r) => (
        <Space size="small" wrap>
          <Button size="small" onClick={() => setDetailNo(r.stocktakeNo)}>
            明细
          </Button>
          {r.state === 'created' ? (
            <>
              <Popconfirm
                title="确认关单？"
                description="将按实盘数与当前账面的差异自动调整库存"
                onConfirm={() => doClose(r.stocktakeNo)}
              >
                <Button
                  size="small"
                  type="primary"
                  loading={close.isPending && close.variables === r.stocktakeNo}
                >
                  关单
                </Button>
              </Popconfirm>
              <Popconfirm
                title="确认取消该盘点单？（不调整库存）"
                onConfirm={() => doCancel(r.stocktakeNo)}
              >
                <Button
                  size="small"
                  danger
                  loading={cancel.isPending && cancel.variables === r.stocktakeNo}
                >
                  取消
                </Button>
              </Popconfirm>
            </>
          ) : null}
        </Space>
      ),
    },
  ];

  return (
    <div className="app-fill list-page" style={{ display: 'flex', flexDirection: 'column', gap: 16, flex: 1, minHeight: 0 }}>
      <PageHeader
        title="盘点"
        subtitle="录实盘数，关单自动按差异调整库存"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
            新建盘点
          </Button>
        }
      />
      <Card className="list-card">
        <Table<Stocktake>
          rowKey="id"
          columns={columns}
          dataSource={rows ?? []}
          loading={isLoading}
          pagination={pagination}
          locale={{ emptyText: '还没有盘点单' }}
        />
        <CreateStocktakeModal open={createOpen} onClose={() => setCreateOpen(false)} />
        <StocktakeDetailModal
          no={detailNo}
          onClose={() => {
            setDetailNo(null);
            setPrintDoc(null);
          }}
          onPreview={setPrintDoc}
        />
        <DocumentPrintHost
          rootId="stocktake-print-area"
          kind="stocktake"
          preview={printDoc}
          onClose={() => setPrintDoc(null)}
          title={stocktakePrintTitle}
          renderDoc={(doc) => <StocktakePrintSheet doc={doc} />}
        />
      </Card>
    </div>
  );
}

/**
 * 新建盘点：范围（全场 = 含默认库位 DEFAULT；指定库位 = 勾选，DEFAULT 可显式勾入）
 * + 备注。创建即生成待盘明细行（按当时账面余量快照）。
 */
function CreateStocktakeModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = AntApp.useApp();
  const [form] = Form.useForm();
  const scopeMode = Form.useWatch('scopeMode', form);
  const create = useCreateStocktake();
  const { data: locations } = useLocations();
  useEffect(() => {
    if (open) form.resetFields();
  }, [open, form]);
  useSeededField(form, 'stocktakeNo', open ? 'stocktake' : null);

  const submit = async (values: {
    scopeMode: 'all' | 'scoped';
    locationCodes?: string[];
    note?: string;
    stocktakeNo?: string;
  }) => {
    if (values.scopeMode === 'scoped' && (!values.locationCodes || values.locationCodes.length === 0)) {
      message.error('指定库位模式请至少勾选一个库位');
      return;
    }
    try {
      const stocktakeNo = filledCode(values.stocktakeNo);
      const r = await create.mutateAsync({
        ...(stocktakeNo ? { stocktakeNo } : {}),
        locationCodes: values.scopeMode === 'scoped' ? values.locationCodes : undefined,
        note: values.note || undefined,
      });
      message.success(`盘点单 ${r.stocktakeNo} 已创建：待盘 ${r.lineCount} 行`);
      onClose();
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : `创建失败：${String(e)}`);
    }
  };

  return (
    <Modal
      title="新建盘点"
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      confirmLoading={create.isPending}
      destroyOnHidden
    >
      <Typography.Paragraph type="secondary">
        创建时立即按当前账面余量生成待盘明细行（每个有余量的 SKU×库位×批次桶一行）。
      </Typography.Paragraph>
      <Form form={form} layout="vertical" onFinish={submit} initialValues={{ scopeMode: 'all' }}>
        <Form.Item name="stocktakeNo" label="盘点单号" extra="已填入建议编号，可以改。留空则按编号规则生成。">
          <Input aria-label="盘点单号" />
        </Form.Item>
        <Form.Item name="scopeMode" label="盘点范围">
          <Radio.Group
            options={[
              { value: 'all', label: '全场盘点（含默认库位 DEFAULT）' },
              { value: 'scoped', label: '指定库位' },
            ]}
          />
        </Form.Item>
        {scopeMode === 'scoped' ? (
          <Form.Item name="locationCodes" label="勾选库位">
            <Checkbox.Group
              options={[
                { label: 'DEFAULT（默认库位，未指定库位库存的归宿）', value: 'DEFAULT' },
                ...(locations ?? []).map((l) => ({
                  label: `${l.locationCode} · ${l.name}`,
                  value: l.locationCode,
                })),
              ]}
            />
          </Form.Item>
        ) : null}
        <Form.Item name="note" label="备注（可选，如 月度大盘）">
          <Input />
        </Form.Item>
      </Form>
    </Modal>
  );
}

/**
 * 盘点明细：逐行账面快照 / 实盘数 / 当前账面 / 差异。盘点中可录实盘——
 * 失焦或回车即提交（每次录入 = 一条 counted 事件，重盘后到者胜）。
 * 草稿 keyed by 单号+桶：切换单据不串行；未修改的行不会重复提交。
 * 实盘数认「120」或「5箱」：包装写法当场折成基本单位落草稿，提交后回到折算结果。
 * 扫码定位（M18）：扫条码 / 编码 / 箱码把明细过滤到该 SKU 的行——同 SKU 多桶
 * （多库位/批次）全部列出供逐桶录数；Tag 可点 × 清除恢复全表。
 */
function StocktakeDetailModal({
  no,
  onClose,
  onPreview,
}: {
  no: string | null;
  onClose: () => void;
  onPreview: (doc: StocktakeDetail) => void;
}) {
  const pagination = useClientPagination();
  const { message } = AntApp.useApp();
  const detail = useStocktakeDetail(no);
  const count = useCountStocktake();
  const close = useCloseStocktake();
  const { data: skus } = useSkus();
  const [drafts, setDrafts] = useState<Record<string, number>>({});
  /** 实盘数输入框的文本层（录入中）：「5箱」在这层；草稿始终是折算后的基本单位数 */
  const [texts, setTexts] = useState<Record<string, string | undefined>>({});
  const [scanFilter, setScanFilter] = useState('');
  const [freshGtin, setFreshGtin] = useState<string | null>(null);
  const [lastScan, setLastScan] = useState('');

  const isOpen = detail.data?.state === 'created';
  const lineKey = (l: StocktakeLine) => `${no}:${l.skuCode}@${l.locationCode}@${l.batchNo}`;

  // 切换单据/关闭时清空扫码过滤（草稿 keyed by 单号+桶，天然不串行）
  useEffect(() => {
    setScanFilter('');
  }, [no]);

  const locateSku = (skuCode: string, parsed?: Gs1ParseResult) => {
    let hit = (detail.data?.lines ?? []).filter((line) => line.skuCode === skuCode);
    if (parsed?.batchNo) {
      const batched = hit.filter((line) => line.batchNo === parsed.batchNo);
      if (batched.length === 0) {
        message.warning(`批次 ${parsed.batchNo} 不在这张盘点里`);
        return;
      }
      hit = batched;
    }
    if (hit.length === 0) {
      message.warning(`SKU ${skuCode} 不在盘点明细中`);
      return;
    }
    setScanFilter(skuCode);
    if (parsed && gs1FillsQuantity(parsed) && hit.length === 1 && hit[0]) {
      const key = lineKey(hit[0]);
      const text = parsed.unit ? `${parsed.quantity ?? ''}${parsed.unit}` : String(parsed.quantity ?? '');
      setTexts((prev) => ({ ...prev, [key]: text }));
      message.info(`${skuCode} 数量已填上，确认后才入账`);
    }
  };

  const applyScan = async (code: string) => {
    setLastScan(code);
    let parsed: Gs1ParseResult | null = null;
    try {
      parsed = await readGs1Scan(code);
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : '解析失败');
      return;
    }
    if (parsed?.kind === 'invalid') {
      message.error(parsed.reason ?? '这个码解不开');
      return;
    }
    if (parsed?.kind === 'gs1' && parsed.fresh) {
      setFreshGtin(parsed.gtin ?? code);
      return;
    }
    if (parsed?.kind === 'gs1' && parsed.skuCode) {
      if (parsed.archived) {
        message.warning(`${parsed.skuCode} 已停用`);
        return;
      }
      locateSku(parsed.skuCode, parsed);
      return;
    }
    const target = findScanTarget(skus ?? [], code);
    if (!target) {
      message.warning(`没有条码/编码为 ${code} 的 SKU`);
      return;
    }
    const hint = packageHint(target);
    if (hint) message.info(`${hint}，实盘数可直接写 N${target.unit}`);
    locateSku(target.sku.skuCode);
  };

  const handleScan = (code: string) => {
    void applyScan(code);
  };

  const skuOf = (l: StocktakeLine) => skus?.find((s) => s.skuCode === l.skuCode);

  /** 「5箱」折成基本单位；「120」「120瓶」原样。单位认不出时调用方不写草稿。 */
  const baseQty = (parsed: { quantity: number; unit?: string }, sku: ReturnType<typeof skuOf>): number => {
    if (!parsed.unit) return parsed.quantity;
    const ratio = sku?.packages?.find((p) => p.unit === parsed.unit)?.ratio;
    return ratio ? Number((parsed.quantity * ratio).toFixed(3)) : parsed.quantity;
  };

  /** 这一行的实盘数（基本单位）：录入中以文本层为准（认不出 = null），否则取草稿 / 已盘值 */
  const countedOf = (l: StocktakeLine): number | null => {
    const typed = texts[lineKey(l)];
    if (typed !== undefined) {
      const parsed = parseQtyText(typed, skuOf(l));
      return parsed ? baseQty(parsed, skuOf(l)) : null;
    }
    return drafts[lineKey(l)] ?? l.countedQty ?? null;
  };

  /** 认不出的录入（「3盒」「12a」）作废：丢掉文本层与草稿，退回已盘值 */
  const revert = (key: string) => {
    setTexts((t) => ({ ...t, [key]: undefined }));
    setDrafts((d) => {
      const { [key]: _dropped, ...rest } = d;
      return rest;
    });
  };

  const commit = (line: StocktakeLine) => {
    if (!no) return;
    const key = lineKey(line);
    const v = countedOf(line);
    if (texts[key] !== undefined && v === null) return revert(key);
    // 落盘后输入框回到折算结果（如「5箱」→「120」）
    setTexts((t) => ({ ...t, [key]: undefined }));
    if (v === null || v === line.countedQty) return; // 未修改不提交
    count
      .mutateAsync({
        no,
        body: {
          skuCode: line.skuCode,
          locationCode: line.locationCode,
          batchNo: line.batchNo,
          countedQty: v,
        },
      })
      .then(() => message.success(`${line.skuCode} 实盘数已记录：${describeQty(v, line.unit, skuOf(line)?.packages)}`))
      .catch((e) =>
        message.error(e instanceof ApiError ? e.message : `录入失败：${String(e)}`),
      );
  };

  const doClose = async () => {
    if (!no) return;
    try {
      const r = await close.mutateAsync(no);
      message.success(
        r.adjustedLines > 0
          ? `${no} 已关单：${r.adjustedLines}/${r.totalLines} 行有差异，已调整库存`
          : `${no} 已关单：账实相符，零调整`,
      );
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : `关单失败：${String(e)}`);
    }
  };

  const columns: ColumnsType<StocktakeLine> = [
    { title: 'SKU', dataIndex: 'skuCode', key: 'skuCode', onCell: monoCell },
    { title: '名称', dataIndex: 'name', key: 'name' },
    { title: '库位', dataIndex: 'locationCode', key: 'locationCode', onCell: monoCell },
    { title: '批次', dataIndex: 'batchNo', key: 'batchNo', onCell: monoCell },
    {
      title: '账面快照',
      dataIndex: 'expectedQty',
      key: 'expectedQty',
      align: 'right',
      onCell: numCell,
      render: (v: number, l) => fmtQty(v, l.unit),
    },
    {
      title: '实盘数',
      key: 'countedQty',
      align: 'right',
      onCell: numCell,
      render: (_, l) => {
        if (!isOpen) return l.countedQty !== null ? fmtQty(l.countedQty, l.unit) : '未盘';
        const key = lineKey(l);
        // 录入中显示文本层；落盘后回到折算结果（先看草稿——明细回刷前 countedQty 还是旧值）
        const base = drafts[key] ?? l.countedQty;
        return (
          <Input
            size="small"
            style={{ textAlign: 'right' }}
            placeholder="待盘，如 120 或 5箱"
            aria-label={`实盘数 ${l.skuCode} ${l.locationCode} ${l.batchNo}`}
            value={texts[key] ?? (base !== null && base !== undefined ? String(base) : '')}
            onChange={(e) => {
              const raw = e.target.value;
              setTexts((t) => ({ ...t, [key]: raw }));
              // 认得出（「120」「5箱」）才更新草稿；认不出的留在文本层，失焦/回车时整条作废
              const parsed = parseQtyText(raw, skuOf(l));
              if (parsed) setDrafts((d) => ({ ...d, [key]: baseQty(parsed, skuOf(l)) }));
            }}
            onBlur={() => commit(l)}
            onPressEnter={() => commit(l)}
          />
        );
      },
    },
    {
      title: '当前账面',
      dataIndex: 'bookQty',
      key: 'bookQty',
      align: 'right',
      onCell: numCell,
      render: (v: number, l) => fmtQty(v, l.unit),
    },
    {
      title: '差异',
      key: 'delta',
      align: 'right',
      onCell: numCell,
      render: (_, l) => {
        const counted = countedOf(l);
        if (counted === null) {
          return <Typography.Text type="secondary">—</Typography.Text>;
        }
        const delta = counted - l.bookQty;
        if (delta === 0) return <Typography.Text type="secondary">0</Typography.Text>;
        return (
          <Typography.Text type={delta > 0 ? 'success' : 'danger'}>
            {delta > 0 ? `+${delta}` : delta}
          </Typography.Text>
        );
      },
    },
  ];

  const d = detail.data;
  return (
    <Modal
      title={no ? `盘点明细：${no}` : '盘点明细'}
      open={no !== null}
      onCancel={onClose}
      width={860}
      footer={
        <Space>
          {d && d.state === 'created' ? (
            <Popconfirm
              title="确认关单？"
              description="将按实盘数与当前账面的差异自动调整库存"
              onConfirm={doClose}
            >
              <Button type="primary" loading={close.isPending}>
                关单
              </Button>
            </Popconfirm>
          ) : null}
          {d ? (
            <Button icon={<PrinterOutlined aria-hidden />} onClick={() => onPreview(d)}>
              打印预览
            </Button>
          ) : null}
          <Button onClick={onClose}>关闭</Button>
        </Space>
      }
    >
      {d ? (
        <Space direction="vertical" style={{ width: '100%' }} size="middle">
          <Space size="large" wrap>
            <Tag color={STATE_TAG[d.state]?.color ?? 'default'}>
              {STATE_TAG[d.state]?.label ?? d.state}
            </Tag>
            <Typography.Text>范围：{d.scope === '全场' ? '全场' : d.scope.join('，')}</Typography.Text>
            <Typography.Text>
              进度：{d.countedCount}/{d.lineCount}
            </Typography.Text>
            {d.note ? <Typography.Text type="secondary">备注：{d.note}</Typography.Text> : null}
          </Space>
          <Space wrap>
            <ScanInput onScan={handleScan} placeholder="扫条码、编码或 GS1 码，定位到这一行" />
            <Gs1FreshModal
              gtin={freshGtin}
              skus={(skus ?? []).filter((item) => (item.status ?? 'active') !== 'archived')}
              onClose={() => setFreshGtin(null)}
              onBound={() => {
                const code = lastScan;
                setFreshGtin(null);
                if (code) void applyScan(code);
              }}
            />
            {scanFilter ? (
              <Tag closable onClose={() => setScanFilter('')} color="blue">
                只显示 {scanFilter}
              </Tag>
            ) : null}
          </Space>
          <Table<StocktakeLine>
            rowKey={(l) => `${l.skuCode}@${l.locationCode}@${l.batchNo}`}
            columns={columns}
            dataSource={scanFilter ? d.lines.filter((l) => l.skuCode === scanFilter) : d.lines}
            pagination={pagination}
            size="small"
            locale={{ emptyText: scanFilter ? `没有 ${scanFilter} 的待盘行` : '范围内没有待盘的库存桶' }}
          />
          {isOpen ? (
            <Typography.Text type="secondary">
              实盘数可写 120 或 5箱（按包装折算）。输入后失焦或回车即保存；同桶重盘后录覆盖先录。全部行录完后即可关单。
            </Typography.Text>
          ) : null}
        </Space>
      ) : (
        <Typography.Text type="secondary">加载中…</Typography.Text>
      )}
    </Modal>
  );
}
