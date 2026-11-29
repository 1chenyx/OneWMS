import { useState } from 'react';
import { EditOutlined, PlusOutlined } from '@ant-design/icons';
import { App, Button, Card, Checkbox, Input, Popconfirm, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { FieldExtension } from '@one/core';
import { useArchiveSku, useProfileSnapshot, useSkus, useUnarchiveSku } from '../api/hooks';
import { variantLabel } from '../api/client';
import type { Sku } from '../api/client';
import { rowsOf, totalOf, useListPage, type ListPage } from '../api/page';
import SkuFormModal from '../components/SkuFormModal';
import PageHeader from '../components/PageHeader';
import { SkuSheetPort } from '../components/sheet-specs';
import { serverPagination, monoCell, numCell, MONO_STYLE } from '../components/table-style';
import { fmtPrice, fmtUnitWithPackages } from '../lib/format';

/**
 * 货品档案——库存、单据和扫码都记在这一层。动态列是 Profile 配置的第一个真实消费闭环：
 * 列 = 固定列（编码/名称/所属规格款·规格/条码/单位/安全库存/状态/更新时间）+ schema.entities.sku.extensions
 * 中 visible !== false 的扩展列（dataIndex 指向 extData[key]）。
 * 在 AI 对话页确认「隐藏字段」提议后切回本页，列即消失（数据保留）。
 * 搜索框（M18）：编码/名称/条码 三字段模糊（服务端 q 参数），回车/点按钮触发。
 * 安全库存列（M20）：低库存预警阈值，0 显 -（不预警）。
 * 单位列（A3）：基本单位 kg / 箱 / 件…，空显 -；定义了包装换算的显 `瓶（箱=24、包=6）`。
 * 软停用（A2）：默认只列启用档；勾「显示已停用」拉全量；停用档灰 Tag + 恢复按钮——
 * 建错的档案从此有归宿（隐藏 + 退出预警），数据一条不删、可随时恢复。
 * 多规格：挂了规格款的货品在「所属规格款 · 规格」列显示款编码 + 组合（红 / S）；
 * 独立货品显 -。维度定义在「规格款」页。
 */
export default function SkusPage() {
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const list = useListPage(`${query}|${showArchived ? 1 : 0}`);
  const { data: skus, isLoading } = useSkus(query || undefined, showArchived, {
    limit: list.limit,
    offset: list.offset,
  });
  const skuPayload = skus as Sku[] | ListPage<Sku> | undefined;
  const rows = rowsOf(skuPayload);
  const snapshot = useProfileSnapshot();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Sku | null>(null);
  const { message } = App.useApp();
  const archive = useArchiveSku();
  const unarchive = useUnarchiveSku();

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (sku: Sku) => {
    setEditing(sku);
    setFormOpen(true);
  };

  const toggleArchive = (sku: Sku) => {
    const archived = (sku.status ?? 'active') === 'archived';
    const run = archived ? unarchive.mutateAsync(sku.skuCode) : archive.mutateAsync(sku.skuCode);
    run
      .then(() => message.success(archived ? `已恢复 ${sku.skuCode}` : `已停用 ${sku.skuCode}`))
      .catch((e: Error) => message.error(e.message));
  };

  const extensions = (snapshot.data?.schema.entities['sku']?.extensions ?? []).filter((e) => e.visible);
  const priceOn = snapshot.data?.modules['module.price']?.enabled === true;

  const columns: ColumnsType<Sku> = [
    {
      title: '编码',
      dataIndex: 'skuCode',
      key: 'skuCode',
      onCell: monoCell,
      render: (v: string, r) => (
        <>
          {v}
          {(r.status ?? 'active') === 'archived' ? (
            <Tag style={{ marginLeft: 8 }}>已停用</Tag>
          ) : null}
        </>
      ),
    },
    { title: '名称', dataIndex: 'name', key: 'name' },
    {
      // 多规格：挂了商品的 SKU 显示「商品码 + 规格组合」；独立 SKU 显 -
      title: '所属规格款 · 规格',
      key: 'product',
      render: (_, r) =>
        r.productCode ? (
          <>
            <span style={MONO_STYLE}>{r.productCode}</span>{' '}
            {variantLabel(r) ? <Tag color="blue">{variantLabel(r)}</Tag> : null}
          </>
        ) : (
          <Typography.Text type="secondary">-</Typography.Text>
        ),
    },
    {
      title: '条码',
      dataIndex: 'barcode',
      key: 'barcode',
      onCell: monoCell,
      render: (v: string | null) => v ?? <Typography.Text type="secondary">-</Typography.Text>,
    },
    {
      // 基本单位 + 包装换算：`瓶（箱=24、包=6）`；没包装就是基本单位本身。
      // 继承商品的默认值时加个「继承」标（改默认去商品上改，全部规格一起生效）
      title: '单位',
      dataIndex: 'unit',
      key: 'unit',
      render: (v: string | null, r) => {
        const text = fmtUnitWithPackages(v, r.packages);
        if (text === '-') return <Typography.Text type="secondary">-</Typography.Text>;
        const inherited = Boolean(r.productCode) && (r.unitInherited || r.packagesInherited);
        return (
          <span>
            {text}
            {inherited ? (
              <Tag style={{ marginInlineStart: 4, marginInlineEnd: 0 }} title="跟随商品默认，改默认去商品上改">
                继承
              </Tag>
            ) : null}
          </span>
        );
      },
    },
    {
      title: '安全库存',
      dataIndex: 'reorderPoint',
      key: 'reorderPoint',
      align: 'right',
      onCell: numCell,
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
            title: '售价',
            dataIndex: 'salePrice',
            key: 'salePrice',
            align: 'right' as const,
            onCell: numCell,
            render: (v: number | undefined) =>
              typeof v === 'number' ? fmtPrice(v) : <Typography.Text type="secondary">-</Typography.Text>,
          },
          {
            title: '参考毛利',
            key: 'margin',
            align: 'right' as const,
            onCell: numCell,
            render: (_: unknown, r: Sku) =>
              typeof r.salePrice === 'number' && typeof r.costPrice === 'number' ? (
                fmtPrice(Math.round((r.salePrice - r.costPrice) * 10000) / 10000)
              ) : (
                <Typography.Text type="secondary">-</Typography.Text>
              ),
          },
        ]
      : []),
    ...extensions.map((ext: FieldExtension) => ({
      title: ext.label,
      key: ext.key,
      dataIndex: ['extData', ext.key] as const,
      render: renderExtValue,
    })),
    {
      title: '更新时间',
      dataIndex: 'updatedAt',
      key: 'updatedAt',
      render: (v: string) => v.slice(0, 19).replace('T', ' '),
      sorter: (a, b) => a.updatedAt.localeCompare(b.updatedAt),
    },
    {
      title: '操作',
      key: 'actions',
      width: 170,
      render: (_, r) => {
        const archived = (r.status ?? 'active') === 'archived';
        return (
          <>
            <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(r)}>
              编辑
            </Button>{' '}
            {archived ? (
              <Popconfirm
                title="恢复这个货品？"
                description="恢复后重新出现在列表、选择器与预警里"
                onConfirm={() => toggleArchive(r)}
              >
                <Button size="small">恢复</Button>
              </Popconfirm>
            ) : (
              <Popconfirm
                title="停用这个货品？"
                description="列表与选择器隐藏、退出预警；剩余库存不受影响，可随时恢复"
                onConfirm={() => toggleArchive(r)}
              >
                <Button size="small" danger>
                  停用
                </Button>
              </Popconfirm>
            )}
          </>
        );
      },
    },
  ];

  return (
    <div className="app-fill list-page" style={{ display: 'flex', flexDirection: 'column', gap: 16, flex: 1, minHeight: 0 }}>
      <PageHeader
        title="货品档案"
        subtitle="库存、单据和扫码都记在这一层：编码、条码、安全库存与扩展字段"
        extra={
          <>
            <Input.Search
              allowClear
              placeholder="按编码/名称/条码搜索"
              onSearch={(v) => setQuery(v.trim())}
              style={{ width: 220 }}
            />
            <Checkbox
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            >
              显示已停用
            </Checkbox>
            <SkuSheetPort extensions={extensions} />
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              新建货品
            </Button>
          </>
        }
      />
      <Card className="list-card">
        <Table<Sku>
          rowKey="id"
          columns={columns}
          dataSource={rows}
          loading={isLoading}
          pagination={serverPagination({
            current: list.page,
            pageSize: list.pageSize,
            total: totalOf(skuPayload),
            onChange: list.onChange,
          })}
          locale={{ emptyText: query ? '没有匹配的货品' : '还没有货品。点右上角新建，或让 AI 帮你建' }}
        />
        {extensions.length === 0 && rows.length > 0 ? (
          <Typography.Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
            扩展字段全部隐藏中。想让 AI 增加/恢复字段，去「AI 对话」页提需求。
          </Typography.Text>
        ) : null}
        <SkuFormModal open={formOpen} onClose={() => setFormOpen(false)} sku={editing} />
      </Card>
    </div>
  );
}

/** 扩展列值渲染：布尔中文化、对象序列化、空值占位 */
function renderExtValue(v: unknown) {
  if (v === undefined || v === null || v === '') return <Typography.Text type="secondary">-</Typography.Text>;
  if (typeof v === 'boolean') return v ? '是' : '否';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
