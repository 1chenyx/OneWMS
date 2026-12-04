import { useState } from 'react';
import { EditOutlined, LockOutlined } from '@ant-design/icons';
import { App as AntApp, Button, Card, Checkbox, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  useAdjustInventory,
  useCreateHold,
  useHolds,
  useInventory,
  useInventorySlices,
  useLocations,
  useOwners,
  useProfileSnapshot,
  useReleaseHold,
  useSkus,
  useWarehouses,
} from '../api/hooks';
import { ApiError, api, skuLabel } from '../api/client';
import type { Gs1ParseResult, Sku } from '../api/client';
import type { InventoryRow, InventorySliceDetail, InventorySliceRow, InventorySliceView } from '../api/client';
import { isListPage, rowsOf, useListPage } from '../api/page';
import type { InventoryListPage } from '../api/wms-api';
import { useAppNav } from '../app-nav';
import ScanInput from '../components/ScanInput';
import Gs1FreshModal from '../components/Gs1FreshModal';
import PageHeader from '../components/PageHeader';
import ReplenishModal from '../components/ReplenishModal';
import { InventorySheetPort } from '../components/sheet-specs';
import { serverPagination, monoCell, numCell } from '../components/table-style';
import { fmtMoney, fmtPrice, fmtQty, fmtUnitWithPackages } from '../lib/format';
import { gs1FillsQuantity, readGs1Scan } from '../lib/gs1-scan';
import { findScanTarget, packageHint, parseDeltaText } from '../lib/scan';
import { downloadXlsx, xlsxName } from '../lib/sheet';
import { downloadCsv, fileStamp, toCsv } from '../lib/csv';

/**
 * 库存页：默认按 SKU 合计（余量 / 冻结 / 可用量 / 安全库存）。
 * 按库位、按批次、按仓库时，同一组排在一起，只显示实物余量。
 * 在按 SKU 上筛了库位、批次、仓库时，同样只显示实物余量。
 * 多货主开着时，合计、冻结和可用量按货主分开。关掉时仍按商品合计。
 * 调整走 wms.inventory.adjust；冻结走 wms.inventory.hold / release。
 * AI 跳转携带的 skuCode 预填过滤框。扫条码或编码打开该 SKU 的调整弹窗。
 */
export default function InventoryPage() {
  const { message } = AntApp.useApp();
  const { takeInitialFilter } = useAppNav();
  const [keyword, setKeyword] = useState(() => takeInitialFilter()?.skuCode ?? '');
  const [freshGtin, setFreshGtin] = useState<string | null>(null);
  const [lastScan, setLastScan] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [view, setView] = useState<InventorySliceView>('sku');
  const [locationCode, setLocationCode] = useState<string | undefined>();
  const [batchNo, setBatchNo] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState<string | undefined>();
  const snapshot = useProfileSnapshot();
  const warehouseOn = snapshot.data?.modules['module.warehouse']?.enabled === true;
  const ownerOn = snapshot.data?.modules['module.owner']?.enabled === true;
  const { data: owners } = useOwners(ownerOn);
  const [ownerFilter, setOwnerFilter] = useState<string | undefined>();
  const activeView: InventorySliceView = view === 'warehouse' && !warehouseOn ? 'sku' : view;
  const kw = keyword.trim();
  const batchKey = batchNo.trim();
  const warehouseKey = warehouseOn ? (warehouseFilter ?? '') : '';
  const dimensionFiltered = Boolean(locationCode || batchKey || warehouseKey);
  const sliced = activeView !== 'sku' || dimensionFiltered;
  const ownerKey = ownerOn ? (ownerFilter ?? '') : '';
  const list = useListPage(`${activeView}|${kw}|${sliced ? 0 : lowOnly ? 1 : 0}|${locationCode ?? ''}|${batchKey}|${warehouseKey}|${ownerKey}`);
  const { data, isLoading } = useInventory({
    q: kw || undefined,
    lowOnly: sliced ? false : lowOnly,
    ...(ownerKey ? { ownerCode: ownerKey } : {}),
    limit: list.limit,
    offset: list.offset,
  });
  const sliceQuery = useInventorySlices(
    sliced
      ? {
          view: activeView,
          q: kw || undefined,
          locationCode,
          batchNo: batchKey || undefined,
          ...(warehouseKey === '__unassigned__'
            ? { unassigned: true }
            : warehouseKey
              ? { warehouseCode: warehouseKey }
              : {}),
          ...(ownerKey ? { ownerCode: ownerKey } : {}),
          limit: list.limit,
          offset: list.offset,
        }
      : null,
  );
  const { data: locations } = useLocations();
  const { data: warehouses } = useWarehouses(warehouseOn);
  const payload = data as InventoryRow[] | InventoryListPage | undefined;
  const loaded = rowsOf(payload);
  const { data: skus } = useSkus();
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [preset, setPreset] = useState<InventoryRow | null>(null);
  const [holdRow, setHoldRow] = useState<InventoryRow | null>(null);
  const [replenishOpen, setReplenishOpen] = useState(false);

  /** 低库存判定（M20）：安全库存 > 0 且可用量 < 阈值（与 wms.inventory.lowstock 工具同一口径） */
  const isLow = (r: InventoryRow) => r.reorderPoint > 0 && r.available < r.reorderPoint;

  // 测试桩返回整表。服务端分页时 q / lowOnly 已经过滤过。
  const visibleRows = isListPage(payload)
    ? loaded
    : loaded
        .filter((r) =>
          kw
            ? r.skuCode.toLowerCase().includes(kw.toLowerCase()) || r.name.toLowerCase().includes(kw.toLowerCase())
            : true,
        )
        .filter((r) => (lowOnly ? isLow(r) : true));

  const openAdjust = (row: InventoryRow | null) => {
    setPreset(row);
    setAdjustOpen(true);
  };

  const openSku = (sku: Sku, hint?: string) => {
    if (hint) message.info(hint);
    const blank = { skuId: sku.id, skuCode: sku.skuCode, name: sku.name, quantity: 0 } as InventoryRow;
    const found = loaded.find((row) => row.skuCode === sku.skuCode);
    if (found || !isListPage(payload)) {
      openAdjust(found ?? blank);
      return;
    }
    void api
      .inventory({ skuCode: sku.skuCode, limit: 1, offset: 0 })
      .then((page) => {
        openAdjust(page.rows[0] ?? blank);
      })
      .catch((e: unknown) => message.error(e instanceof Error ? e.message : String(e)));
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
      const skuCode = parsed.skuCode;
      const sku = (skus ?? []).find((item) => item.skuCode === skuCode);
      if (!sku || parsed.archived || (sku.status ?? 'active') === 'archived') {
        message.warning(`${skuCode} 已停用或没在列表里`);
        return;
      }
      const hint = gs1FillsQuantity(parsed)
        ? `码上数量 ${parsed.quantity ?? ''}${parsed.unit ?? ''}，调整数仍由你填写`
        : undefined;
      openSku(sku, hint);
      return;
    }
    if (parsed?.kind === 'gs1') {
      message.warning('这串码没有商品码');
      return;
    }
    const target = findScanTarget(skus ?? [], code);
    if (!target) {
      message.warning(`没有条码/编码为 ${code} 的 SKU`);
      return;
    }
    openSku(target.sku, packageHint(target) || undefined);
  };

  const handleScan = (code: string) => {
    void applyScan(code);
  };

  const reservationOn = snapshot.data?.modules['module.reservation']?.enabled === true;
  const priceOn = snapshot.data?.modules['module.price']?.enabled === true;
  const replenishOn = snapshot.data?.modules['module.replenish']?.enabled === true;
  const showReserved =
    reservationOn ||
    (isListPage(payload) ? payload.hasReserved : loaded.some((r) => (r.reserved ?? 0) > 0));

  // ── 导出：当前筛选条件下的全量数据（服务端分页，按 200/页循环拉全）──
  const [exporting, setExporting] = useState(false);
  const fetchAllExport = async (): Promise<{ headers: string[]; rows: unknown[][] }> => {
    if (sliced) {
      const all: InventorySliceRow[] = [];
      for (let offset = 0; ; offset += 200) {
        const page = await api.inventorySlices({
          view: activeView,
          q: kw || undefined,
          locationCode,
          batchNo: batchKey || undefined,
          ...(warehouseKey === '__unassigned__'
            ? { unassigned: true }
            : warehouseKey
              ? { warehouseCode: warehouseKey }
              : {}),
          ...(ownerKey ? { ownerCode: ownerKey } : {}),
          limit: 200,
          offset,
        });
        all.push(...page.rows);
        if (!page.hasMore || page.rows.length === 0) break;
      }
      const ownerHead = ownerOn ? ['货主'] : [];
      const ownerCell = (row: InventorySliceRow) => (ownerOn ? [row.ownerCode ?? '未归属'] : []);
      const headers =
        activeView === 'location'
          ? ['编码', '名称', ...ownerHead, '库位', '库位名称', '余量']
          : activeView === 'batch'
            ? ['编码', '名称', ...ownerHead, '批次', '效期', '余量']
            : activeView === 'warehouse'
              ? ['仓库', '编码', '名称', ...ownerHead, '余量']
              : ['编码', '名称', ...ownerHead, '余量'];
      return {
        headers,
        rows: all.map((r) => {
          const qty = r.quantity;
          const owner = ownerCell(r);
          if (activeView === 'location') return [r.skuCode, r.name, ...owner, r.locationCode ?? '', r.locationName ?? '', qty];
          if (activeView === 'batch') return [r.skuCode, r.name, ...owner, r.batchNo ?? '', r.batchExpiryDate ?? '', qty];
          if (activeView === 'warehouse') return [warehouseLabel(r), r.skuCode, r.name, ...owner, qty];
          return [r.skuCode, r.name, ...owner, qty];
        }),
      };
    }
    const all: InventoryRow[] = [];
    for (let offset = 0; ; offset += 200) {
      const page = await api.inventory({
        q: kw || undefined,
        lowOnly,
        ...(ownerKey ? { ownerCode: ownerKey } : {}),
        limit: 200,
        offset,
      });
      all.push(...page.rows);
      if (!page.hasMore || page.rows.length === 0) break;
    }
    const withReserved = reservationOn || all.some((r) => (r.reserved ?? 0) > 0);
    const headers = [
      '编码',
      '名称',
      ...(ownerOn ? ['货主'] : []),
      '当前余量',
      '冻结量',
      ...(withReserved ? ['预占'] : []),
      '可用量',
      '安全库存',
      ...(priceOn ? ['成本价', '库存金额'] : []),
    ];
    return {
      headers,
      rows: all.map((r) => [
        r.skuCode,
        r.name,
        ...(ownerOn ? [r.ownerCode ?? '未归属'] : []),
        r.quantity,
        r.held,
        ...(withReserved ? [r.reserved ?? 0] : []),
        r.available,
        r.reorderPoint,
        ...(priceOn ? [r.costPrice ?? '', r.stockValue ?? ''] : []),
      ]),
    };
  };

  const doExport = async (format: 'csv' | 'xlsx') => {
    setExporting(true);
    try {
      const table = await fetchAllExport();
      if (format === 'xlsx') {
        await downloadXlsx(xlsxName('库存汇总'), '库存汇总', table);
      } else {
        downloadCsv(`库存汇总-${fileStamp()}.csv`, toCsv(table.headers, table.rows));
      }
      message.success(`已导出 ${table.rows.length} 行（当前筛选条件下的全量数据）`);
    } catch (e) {
      message.error(e instanceof Error ? e.message : `导出失败：${String(e)}`);
    } finally {
      setExporting(false);
    }
  };

  const columns: ColumnsType<InventoryRow> = [
    { title: '编码', dataIndex: 'skuCode', key: 'skuCode', onCell: monoCell },
    { title: '名称', dataIndex: 'name', key: 'name' },
    ...(ownerOn ? [ownerColumn<InventoryRow>()] : []),
    {
      title: '当前余量',
      dataIndex: 'quantity',
      key: 'quantity',
      align: 'right',
      onCell: numCell,
      sorter: (a, b) => a.quantity - b.quantity,
      render: (v: number, r) => <Typography.Text strong>{fmtQty(v, r.unit)}</Typography.Text>,
    },
    {
      title: '冻结量',
      dataIndex: 'held',
      key: 'held',
      align: 'right',
      onCell: numCell,
      sorter: (a, b) => a.held - b.held,
      render: (v: number, r) =>
        v > 0 ? <Typography.Text type="warning">{fmtQty(v, r.unit)}</Typography.Text> : <Typography.Text type="secondary">-</Typography.Text>,
    },
    ...(showReserved
      ? [
          {
            title: '预占',
            dataIndex: 'reserved',
            key: 'reserved',
            align: 'right' as const,
            onCell: numCell,
            sorter: (a: InventoryRow, b: InventoryRow) => (a.reserved ?? 0) - (b.reserved ?? 0),
            render: (v: number | undefined, r: InventoryRow) =>
              (v ?? 0) > 0 ? (
                <Typography.Text type="warning">{fmtQty(v ?? 0, r.unit)}</Typography.Text>
              ) : (
                <Typography.Text type="secondary">-</Typography.Text>
              ),
          },
        ]
      : []),
    {
      title: '可用量',
      dataIndex: 'available',
      key: 'available',
      align: 'right',
      onCell: numCell,
      sorter: (a, b) => a.available - b.available,
      // 低于安全库存（M20）或为负（M19 物理修正极端态）都标红
      render: (v: number, r) =>
        v < 0 || isLow(r) ? (
          <Typography.Text type="danger" strong={isLow(r)}>
            {fmtQty(v, r.unit)}
          </Typography.Text>
        ) : (
          fmtQty(v, r.unit)
        ),
    },
    {
      title: '安全库存',
      dataIndex: 'reorderPoint',
      key: 'reorderPoint',
      align: 'right',
      onCell: numCell,
      sorter: (a, b) => a.reorderPoint - b.reorderPoint,
      render: (v: number) => (v > 0 ? v : <Typography.Text type="secondary">-</Typography.Text>),
    },
    ...(priceOn
      ? [
          {
            title: '成本价',
            dataIndex: 'costPrice',
            key: 'costPrice',
            align: 'right' as const,
            onCell: numCell,
            render: (v: number | undefined) =>
              typeof v === 'number' ? fmtPrice(v) : <Typography.Text type="secondary">-</Typography.Text>,
          },
          {
            title: '库存金额',
            dataIndex: 'stockValue',
            key: 'stockValue',
            align: 'right' as const,
            onCell: numCell,
            render: (v: number | undefined) =>
              typeof v === 'number' ? fmtMoney(v) : <Typography.Text type="secondary">-</Typography.Text>,
          },
        ]
      : []),
    {
      title: '操作',
      key: 'actions',
      render: (_, r) => (
        <Space size={4}>
          <Button size="small" onClick={() => openAdjust(r)}>
            调整
          </Button>
          <Button size="small" icon={<LockOutlined />} onClick={() => setHoldRow(r)}>
            冻结
          </Button>
        </Space>
      ),
    },
  ];

  const locationOptions = [
    { value: 'DEFAULT', label: 'DEFAULT · 默认库位' },
    ...(locations ?? []).map((location) => ({
      value: location.locationCode,
      label:
        location.name && location.name !== location.locationCode
          ? `${location.locationCode} · ${location.name}`
          : location.locationCode,
    })),
  ];
  const sliceRows = sliceQuery.isError ? [] : (sliceQuery.data?.rows ?? []);
  const sliceMarks = sliceGroupMarks(activeView, sliceRows);

  return (
    <div className="app-fill list-page" style={{ display: 'flex', flexDirection: 'column', gap: 16, flex: 1, minHeight: 0 }}>
      <PageHeader
        title="库存"
        subtitle={inventorySubtitle(activeView, sliced)}
        extra={
          <>
            <ScanInput onScan={handleScan} placeholder="扫条码、编码或 GS1 码，打开调整" />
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
            <Input
              allowClear
              placeholder="按编码/名称过滤"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              style={{ width: 180 }}
            />
            <Select
              aria-label="库位"
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="库位"
              value={locationCode}
              onChange={(value) => setLocationCode(value)}
              options={locationOptions}
              style={{ width: 180 }}
            />
            <Input
              allowClear
              aria-label="批次号"
              placeholder="批次号"
              value={batchNo}
              onChange={(e) => setBatchNo(e.target.value)}
              style={{ width: 140 }}
            />
            {warehouseOn ? (
              <Select
                aria-label="仓库"
                allowClear
                showSearch
                optionFilterProp="label"
                placeholder="仓库"
                value={warehouseFilter}
                onChange={(value) => setWarehouseFilter(value)}
                options={[
                  { value: '__unassigned__', label: '未分仓' },
                  ...(warehouses ?? []).map((warehouse) => ({
                    value: warehouse.warehouseCode,
                    label:
                      warehouse.name && warehouse.name !== warehouse.warehouseCode
                        ? `${warehouse.warehouseCode} · ${warehouse.name}`
                        : warehouse.warehouseCode,
                  })),
                ]}
                style={{ width: 180 }}
              />
            ) : null}
            {ownerOn ? (
              <Select
                aria-label="货主"
                allowClear
                showSearch
                optionFilterProp="label"
                placeholder="货主"
                value={ownerFilter}
                onChange={(value) => setOwnerFilter(value)}
                options={[
                  { value: '__unassigned__', label: '未归属' },
                  ...(owners ?? [])
                    .filter((row) => row.status !== 'archived')
                    .map((row) => ({
                      value: row.ownerCode,
                      label: row.name && row.name !== row.ownerCode ? `${row.ownerCode} · ${row.name}` : row.ownerCode,
                    })),
                ]}
                style={{ width: 180 }}
              />
            ) : null}
            {sliced ? null : (
              <Checkbox checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)}>
                只看低库存
              </Checkbox>
            )}
            {replenishOn ? <Button onClick={() => setReplenishOpen(true)}>生成补货单</Button> : null}
            <Button loading={exporting} onClick={() => doExport('csv')}>导出 CSV</Button>
            <Button loading={exporting} onClick={() => doExport('xlsx')}>导出 Excel</Button>
            <InventorySheetPort reservationOn={reservationOn} priceOn={priceOn} />
            <Button type="primary" icon={<EditOutlined />} onClick={() => openAdjust(null)}>
              库存调整
            </Button>
          </>
        }
      />
      <InventoryViewBar value={activeView} warehouseOn={warehouseOn} onChange={setView} />
      <Card className="list-card">
        {sliced ? (
          <Table<InventorySliceRow>
            className={activeView === 'sku' ? undefined : 'inventory-slice'}
            rowKey="key"
            columns={sliceColumns(activeView, ownerOn, sliceMarks)}
            dataSource={sliceRows}
            rowClassName={
              activeView === 'sku'
                ? undefined
                : (_, index) =>
                    sliceMarks[index] === 'start'
                      ? 'inventory-band inventory-band-start'
                      : 'inventory-band inventory-band-follow'
            }
            loading={sliceQuery.isLoading}
            pagination={serverPagination({
              current: list.page,
              pageSize: list.pageSize,
              total: sliceQuery.isError ? 0 : (sliceQuery.data?.total ?? 0),
              onChange: list.onChange,
            })}
            locale={{
              emptyText: sliceQuery.isError
                ? sliceQuery.error instanceof Error
                  ? sliceQuery.error.message
                  : '库存查询失败'
                : '没有符合条件的实物库存',
            }}
            expandable={{
              rowExpandable: (row) => row.details.length > 0,
              expandedRowRender: (row) => <SliceDetailTable details={row.details} unit={row.unit} view={activeView} />,
            }}
          />
        ) : (
          <Table<InventoryRow>
            rowKey={(row) => `${row.skuId}:${row.ownerCode ?? ''}`}
            columns={columns}
            dataSource={visibleRows}
            loading={isLoading}
            pagination={serverPagination({
              current: list.page,
              pageSize: list.pageSize,
              total: isListPage(payload) ? payload.total : visibleRows.length,
              onChange: list.onChange,
            })}
            locale={{ emptyText: '还没有库存流水（录入期初或调整后出现）' }}
          />
        )}
        <AdjustModal open={adjustOpen} preset={preset} ownerOn={ownerOn} onClose={() => setAdjustOpen(false)} />
        <HoldModal row={holdRow} ownerOn={ownerOn} onClose={() => setHoldRow(null)} />
        {replenishOn ? <ReplenishModal open={replenishOpen} onClose={() => setReplenishOpen(false)} /> : null}
      </Card>
    </div>
  );
}

function inventorySubtitle(view: InventorySliceView, sliced: boolean): string {
  if (view === 'location') return '同一库位的货排在一起。数字是实物余量，展开看这一位上的批次。';
  if (view === 'batch') return '同一批次的货排在一起。数字是实物余量，展开看这一批在哪些库位。';
  if (view === 'warehouse') return '同一仓库的货排在一起。数字是实物余量，展开看库位和批次。';
  if (sliced) return '筛了库位、批次或仓库之后，这里只显示实物余量。';
  return '按货品合计：余量、冻结、可用量。低于安全库存标红。';
}

function InventoryViewBar({
  value,
  warehouseOn,
  onChange,
}: {
  value: InventorySliceView;
  warehouseOn: boolean;
  onChange: (view: InventorySliceView) => void;
}) {
  const options: { value: InventorySliceView; label: string; hint: string }[] = [
    { value: 'sku', label: '按 SKU', hint: '货品合计，含冻结和可用' },
    { value: 'location', label: '按库位', hint: '每个库位上有哪些货' },
    { value: 'batch', label: '按批次', hint: '同一批货在哪些库位' },
  ];
  if (warehouseOn) options.push({ value: 'warehouse', label: '按仓库', hint: '每个仓库的货品合计' });
  return (
    <div className="inventory-views" role="group" aria-label="库存视角">
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            className={on ? 'inventory-view is-on' : 'inventory-view'}
            aria-pressed={on}
            onClick={() => onChange(option.value)}
          >
            <span className="inventory-view-label">{option.label}</span>
            <span className="inventory-view-hint">{option.hint}</span>
          </button>
        );
      })}
    </div>
  );
}

type SliceGroupMark = 'start' | 'follow';

function sliceGroupId(view: InventorySliceView, row: InventorySliceRow): string {
  if (view === 'location') return row.locationCode ?? '';
  if (view === 'batch') return row.batchNo ?? '';
  if (view === 'warehouse') return row.warehouseCode ?? '';
  return row.key;
}

function sliceGroupMarks(view: InventorySliceView, rows: InventorySliceRow[]): SliceGroupMark[] {
  if (view === 'sku') return rows.map(() => 'start');
  return rows.map((row, index) => {
    if (index === 0) return 'start';
    return sliceGroupId(view, row) === sliceGroupId(view, rows[index - 1]!) ? 'follow' : 'start';
  });
}

function DimensionIdentity({ code, name, follow }: { code: string; name?: string | null; follow: boolean }) {
  const showName = !follow && !!name && name !== code;
  const codeNode = <span className={follow ? 'inventory-id-code is-follow' : 'inventory-id-code'}>{code}</span>;
  if (!showName) return codeNode;
  return (
    <div className="inventory-id">
      {codeNode}
      <span className="inventory-id-name">{name}</span>
    </div>
  );
}

function ProductIdentity({ row }: { row: InventorySliceRow }) {
  const codeNode = <span className="inventory-id-code">{row.skuCode}</span>;
  if (!row.name) return codeNode;
  return (
    <div className="inventory-id">
      {codeNode}
      <span className="inventory-id-name">{row.name}</span>
    </div>
  );
}

function ownerColumn<T extends { ownerCode?: string }>(): ColumnsType<T>[number] {
  return {
    title: '货主',
    key: 'owner',
    render: (_, row) => row.ownerCode ?? '未归属',
  };
}

function sliceColumns(
  view: InventorySliceView,
  ownerOn: boolean,
  marks: SliceGroupMark[],
): ColumnsType<InventorySliceRow> {
  const followAt = (index: number | undefined) => index != null && marks[index] === 'follow';
  const dimCell = (_row: InventorySliceRow, index?: number) => ({
    className: followAt(index) ? 'inventory-dim' : 'inventory-dim is-start',
  });
  const quantityColumn: ColumnsType<InventorySliceRow>[number] = {
    title: '余量',
    dataIndex: 'quantity',
    key: 'quantity',
    align: 'right',
    width: 120,
    onCell: numCell,
    render: (value: number, row) => <Typography.Text strong>{fmtQty(value, row.unit)}</Typography.Text>,
  };
  const productColumn: ColumnsType<InventorySliceRow>[number] = {
    title: '货品',
    key: 'sku',
    render: (_, row) => <ProductIdentity row={row} />,
  };
  const owner = ownerOn ? [ownerColumn<InventorySliceRow>()] : [];
  if (view === 'location') {
    return [
      {
        title: '库位',
        key: 'location',
        width: 220,
        onCell: dimCell,
        render: (_, row, index) => (
          <DimensionIdentity code={row.locationCode ?? '—'} name={row.locationName} follow={followAt(index)} />
        ),
      },
      productColumn,
      ...owner,
      quantityColumn,
    ];
  }
  if (view === 'batch') {
    return [
      {
        title: '批次',
        key: 'batch',
        width: 180,
        onCell: dimCell,
        render: (_, row, index) => <DimensionIdentity code={row.batchNo ?? '—'} follow={followAt(index)} />,
      },
      {
        title: '效期',
        dataIndex: 'batchExpiryDate',
        key: 'batchExpiryDate',
        width: 140,
        render: (value: string | null) =>
          value ? <span className="inventory-id-code">{value}</span> : <span className="inventory-id-name">未登记</span>,
      },
      productColumn,
      ...owner,
      quantityColumn,
    ];
  }
  if (view === 'warehouse') {
    return [
      {
        title: '仓库',
        key: 'warehouse',
        width: 240,
        onCell: dimCell,
        render: (_, row, index) => <DimensionIdentity code={warehouseLabel(row)} follow={followAt(index)} />,
      },
      productColumn,
      ...owner,
      quantityColumn,
    ];
  }
  return [
    { title: '编码', dataIndex: 'skuCode', key: 'skuCode', onCell: monoCell },
    { title: '名称', dataIndex: 'name', key: 'name' },
    ...owner,
    quantityColumn,
  ];
}

function warehouseLabel(row: InventorySliceRow): string {
  if (!row.warehouseCode) return row.warehouseName ?? '未分仓';
  if (row.warehouseName && row.warehouseName !== row.warehouseCode) {
    return `${row.warehouseCode} · ${row.warehouseName}`;
  }
  return row.warehouseCode;
}

/** 展开行：这一组合计里，父表没有写出的那一维。按库位看批次，按批次看库位。 */
function SliceDetailTable({
  details,
  unit,
  view,
}: {
  details: InventorySliceDetail[];
  unit: string | null;
  view: InventorySliceView;
}) {
  const locationColumn: ColumnsType<InventorySliceDetail>[number] = {
    title: '库位',
    key: 'location',
    render: (_, detail) => <DimensionIdentity code={detail.locationCode} name={detail.locationName} follow={false} />,
  };
  const batchColumn: ColumnsType<InventorySliceDetail>[number] = {
    title: '批次',
    dataIndex: 'batchNo',
    key: 'batchNo',
    onCell: monoCell,
  };
  const expiryColumn: ColumnsType<InventorySliceDetail>[number] = {
    title: '效期',
    dataIndex: 'batchExpiryDate',
    key: 'batchExpiryDate',
    render: (value: string | null) => value ?? '未登记',
  };
  const quantityColumn: ColumnsType<InventorySliceDetail>[number] = {
    title: '余量',
    dataIndex: 'quantity',
    key: 'quantity',
    align: 'right',
    onCell: numCell,
    render: (value: number) => <Typography.Text strong>{fmtQty(value, unit)}</Typography.Text>,
  };
  const columns =
    view === 'location'
      ? [batchColumn, expiryColumn, quantityColumn]
      : view === 'batch'
        ? [locationColumn, quantityColumn]
        : [locationColumn, batchColumn, expiryColumn, quantityColumn];
  return (
    <Table<InventorySliceDetail>
      size="small"
      rowKey={(detail) => `${detail.locationCode}@${detail.batchNo}`}
      pagination={false}
      dataSource={details}
      columns={columns}
      style={{ maxWidth: view === 'warehouse' || view === 'sku' ? 640 : 420 }}
    />
  );
}

/**
 * 冻结管理弹窗（M19）：上半 = 该 SKU 活动冻结清单（逐笔释放，Popconfirm 确认）；
 * 下半 = 追加冻结表单（数量 + 原因）。冻结不改物理库存——可用量 = 余量 − 冻结，
 * 单据出库（拣货/发货）按可用量拦截；调整/移库/盘点修正不受影响。
 */
function HoldModal({ row, ownerOn, onClose }: { row: InventoryRow | null; ownerOn: boolean; onClose: () => void }) {
  const { message } = AntApp.useApp();
  const [form] = Form.useForm();
  const { data: holds } = useHolds(row?.skuCode);
  const { data: owners } = useOwners(ownerOn);
  const create = useCreateHold();
  const release = useReleaseHold();
  const pickedOwner = Form.useWatch('ownerCode', form) as string | undefined;
  const lockedOwner = row?.ownerCode;
  const writeOwner = lockedOwner || pickedOwner || '';
  const activeOwners = (owners ?? []).filter((item) => item.status !== 'archived');
  const shownHolds = (holds ?? []).filter((hold) => {
    if (!ownerOn) return true;
    if (writeOwner) return hold.ownerCode === writeOwner;
    return !hold.ownerCode;
  });

  const submit = async (values: { quantity: number; reason?: string; ownerCode?: string }) => {
    if (!row) return;
    const ownerCode = row.ownerCode || values.ownerCode;
    if (ownerOn && !ownerCode) {
      message.warning('未归属库存先划给货主，再冻结');
      return;
    }
    try {
      const r = await create.mutateAsync({
        skuCode: row.skuCode,
        quantity: values.quantity,
        reason: values.reason || undefined,
        ...(ownerOn && ownerCode ? { ownerCode } : {}),
      });
      message.success(`已冻结 ${r.skuCode} × ${r.quantity}（可用 ${r.available}）`);
      form.resetFields();
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : `冻结失败：${String(e)}`);
    }
  };

  const doRelease = async (holdId: string) => {
    try {
      const r = await release.mutateAsync(holdId);
      message.success(`已释放 ${r.skuCode} × ${r.quantity}（可用 ${r.available}）`);
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : `释放失败：${String(e)}`);
    }
  };

  return (
    <Modal
      title={row ? `冻结管理：${row.skuCode} · ${row.name}${row.ownerCode ? ` · ${row.ownerCode}` : ''}` : '冻结管理'}
      open={row !== null}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText="冻结"
      confirmLoading={create.isPending}
      destroyOnHidden
    >
      {row ? (
        <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
          余量 {row.quantity}，冻结 {row.held}，可用 {row.available}。冻结不改物理库存，
          单据出库按可用量拦截；释放后数量回到可用。
          {ownerOn && !row.ownerCode ? ' 未归属库存先划给货主，再按货主冻结。' : ''}
        </Typography.Paragraph>
      ) : null}
      {shownHolds.length > 0 ? (
        <div style={{ marginBottom: 16 }}>
          {shownHolds.map((h) => (
            <Space key={h.id} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
              <span>
                <Typography.Text strong>{h.quantity}</Typography.Text>
                <Typography.Text type="secondary">
                  {' '}
                  · {h.reason}
                  {ownerOn ? ` · ${h.ownerCode ?? '未归属'}` : ''} · {h.createdAt.slice(0, 19).replace('T', ' ')}
                </Typography.Text>
              </span>
              <Popconfirm title={`释放这笔冻结（${h.quantity}）？`} onConfirm={() => doRelease(h.id)}>
                <Button size="small" danger loading={release.isPending}>
                  释放
                </Button>
              </Popconfirm>
            </Space>
          ))}
        </div>
      ) : (
        <Typography.Paragraph type="secondary" style={{ marginBottom: 16 }}>
          该 SKU 暂无活动冻结。
        </Typography.Paragraph>
      )}
      <Form form={form} layout="vertical" onFinish={submit} key={`${row?.skuId ?? ''}:${row?.ownerCode ?? ''}`}>
        {ownerOn && row?.ownerCode ? (
          <Form.Item label="货主">
            <Input value={row.ownerCode} disabled />
          </Form.Item>
        ) : null}
        {ownerOn && row && !row.ownerCode ? (
          <Form.Item name="ownerCode" label="货主" rules={[{ required: true, message: '先选择货主' }]}>
            <Select
              showSearch
              optionFilterProp="label"
              aria-label="货主"
              placeholder="选择货主"
              options={activeOwners.map((item) => ({
                value: item.ownerCode,
                label: item.name && item.name !== item.ownerCode ? `${item.ownerCode} · ${item.name}` : item.ownerCode,
              }))}
              notFoundContent={<Typography.Text type="secondary">还没有在用的货主。到货主页建档，再把未归属库存划过去。</Typography.Text>}
            />
          </Form.Item>
        ) : null}
        <Form.Item
          name="quantity"
          label="追加冻结数量"
          rules={[{ required: true, message: '请输入数量' }]}
        >
          <InputNumber style={{ width: '100%' }} min={0.001} precision={3} placeholder="如 10 或 0.5" />
        </Form.Item>
        <Form.Item name="reason" label="原因（可选，如 质检隔离 / 客订预留）">
          <Input />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function splitSerialText(text: string | undefined): string[] {
  if (!text) return [];
  return text
    .split(/[\s,，]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * 手工调整表单：delta 正数入库、负数出库；库存不可为负由服务端护栏兜底。
 * preset = 从行内进入（SKU 锁定）；null = 从顶部进入（SKU 下拉自选——空库存可录期初）。
 * 数量变化认「20」「-5」「-1箱」：包装写法在提交前折成基本单位（服务端 delta 恒按基本单位计）。
 * module.serial 开启时可以填写序列号；关掉时不出现，空着也不下发。
 */
function AdjustModal({
  open,
  preset,
  ownerOn,
  onClose,
}: {
  open: boolean;
  preset: InventoryRow | null;
  ownerOn: boolean;
  onClose: () => void;
}) {
  const { message } = AntApp.useApp();
  const [form] = Form.useForm();
  const adjust = useAdjustInventory();
  const { data: skus } = useSkus();
  const { data: owners } = useOwners(ownerOn);
  const snapshot = useProfileSnapshot();
  const serialOn = snapshot.data?.modules['module.serial']?.enabled === true;
  const activeOwners = (owners ?? []).filter((item) => item.status !== 'archived');
  const lockedOwner = preset?.ownerCode;
  // useWatch 首帧为 undefined：从行内进入时用 preset 的 SKU 兜底
  const watchedCode = Form.useWatch('skuCode', form) ?? preset?.skuCode;
  const sku = (skus ?? []).find((s) => s.skuCode === watchedCode);

  const submit = async (values: { skuCode: string; delta: string; reason?: string; serials?: string; ownerCode?: string }) => {
    const serials = splitSerialText(values.serials);
    const target = (skus ?? []).find((s) => s.skuCode === values.skuCode);
    const delta = parseDeltaText(values.delta, target);
    if (delta === null || delta === 0) return; // 校验已拦，这里只兜类型
    const ownerCode = lockedOwner || values.ownerCode;
    if (ownerOn && delta > 0 && !ownerCode) {
      message.warning('先选择货主');
      return;
    }
    try {
      const r = await adjust.mutateAsync({
        skuCode: values.skuCode,
        delta,
        reason: values.reason || undefined,
        ...(serials.length > 0 ? { serials } : {}),
        ...(ownerOn && ownerCode ? { ownerCode } : {}),
      });
      message.success(`${r.skuCode} 调整后余量：${r.quantity}`);
      onClose();
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : `调整失败：${String(e)}`);
    }
  };

  return (
    <Modal
      title={preset ? `调整库存：${preset.skuCode} · ${preset.name}` : '库存调整'}
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      confirmLoading={adjust.isPending}
      destroyOnHidden
    >
      {preset ? (
        <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
          当前余量 {preset.quantity}。正数 = 入库，负数 = 出库。
        </Typography.Text>
      ) : null}
      <Form
        form={form}
        layout="vertical"
        onFinish={submit}
        initialValues={preset ? { skuCode: preset.skuCode } : undefined}
      >
        <Form.Item name="skuCode" label="SKU" rules={[{ required: true, message: '请选择 SKU' }]}>
          <Select
            showSearch
            optionFilterProp="label"
            placeholder="选择 SKU"
            disabled={preset !== null}
            options={(skus ?? []).map((s) => ({ value: s.skuCode, label: `${s.skuCode} · ${skuLabel(s)}` }))}
          />
        </Form.Item>
        {ownerOn && lockedOwner ? (
          <Form.Item label="货主">
            <Input value={lockedOwner} disabled />
          </Form.Item>
        ) : null}
        {ownerOn && !lockedOwner ? (
          <Form.Item
            name="ownerCode"
            label="货主"
            extra="正数入库要选在用的货主。未归属的货先到货主页划转，再按货主出库。"
            dependencies={['delta', 'skuCode']}
            rules={[
              {
                validator: (_, value) => {
                  const d = parseDeltaText(String(form.getFieldValue('delta') ?? '').trim(), sku);
                  if (d != null && d > 0 && !value) return Promise.reject(new Error('先选择货主'));
                  return Promise.resolve();
                },
              },
            ]}
          >
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              aria-label="货主"
              placeholder="选择货主"
              options={activeOwners.map((item) => ({
                value: item.ownerCode,
                label: item.name && item.name !== item.ownerCode ? `${item.ownerCode} · ${item.name}` : item.ownerCode,
              }))}
              notFoundContent={<Typography.Text type="secondary">还没有在用的货主。到货主页建档。</Typography.Text>}
            />
          </Form.Item>
        ) : null}
        <Form.Item
          name="delta"
          label="数量变化"
          extra={
            sku?.packages?.length
              ? `可按包装写：${fmtUnitWithPackages(sku.unit, sku.packages)}，如 -1${sku.packages[0].unit}`
              : undefined
          }
          rules={[
            { required: true, message: '请输入变化量' },
            {
              validator: (_, v) => {
                const d = parseDeltaText(String(v ?? '').trim(), sku);
                if (d === null)
                  return Promise.reject(
                    new Error(sku?.packages?.length ? '认不出：数字可带负号，单位可写包装，如 -1箱' : '认不出：数字可带负号，如 20 / -5 / 0.5'),
                  );
                return d === 0 ? Promise.reject(new Error('不能为 0')) : Promise.resolve();
              },
            },
          ]}
          dependencies={['skuCode']}
        >
          <Input placeholder="如 20 / -5 / 0.5 / -1箱" />
        </Form.Item>
        <Form.Item name="reason" label="原因（可选，如 盘点 / 报损 / 期初）">
          <Input />
        </Form.Item>
        {serialOn ? (
          <Form.Item name="serials" label="序列号（按件管理时必填，逗号、空格或换行分开）">
            <Input.TextArea rows={3} placeholder="如 SN-001, SN-002" />
          </Form.Item>
        ) : null}
      </Form>
    </Modal>
  );
}
