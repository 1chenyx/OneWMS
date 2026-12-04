import { useState } from 'react';
import { Alert, App as AntApp, Button, Card, Input, InputNumber, Select, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ApiError } from '../api/client';
import type { Owner } from '../api/client';
import {
  useArchiveOwner,
  useAssignOwner,
  useCreateOwner,
  useOwners,
  useProfileSnapshot,
  useUpdateOwner,
} from '../api/hooks';
import PageHeader from '../components/PageHeader';
import { monoCell, useClientPagination } from '../components/table-style';

function filled(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * 货主档案。模块关掉时不出现在导航里。
 * 新建的入库、出库和库存调整要选一个在用的货主。启用前的库存是未归属，在这里划进去。
 */
export default function OwnersPage() {
  const pagination = useClientPagination();
  const { message } = AntApp.useApp();
  const snapshot = useProfileSnapshot();
  const enabled = snapshot.data?.modules['module.owner']?.enabled === true;
  const owners = useOwners(enabled);
  const create = useCreateOwner();
  const update = useUpdateOwner();
  const archive = useArchiveOwner();
  const assign = useAssignOwner();

  const [ownerCode, setOwnerCode] = useState('');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState<string | null>(null);

  const [skuCode, setSkuCode] = useState('');
  const [quantity, setQuantity] = useState<number | null>(null);
  const [toOwnerCode, setToOwnerCode] = useState<string | undefined>();
  const [fromOwnerCode, setFromOwnerCode] = useState<string | undefined>();
  const [locationCode, setLocationCode] = useState('');
  const [batchNo, setBatchNo] = useState('');

  const fail = (error: unknown, fallback: string) => {
    message.error(error instanceof ApiError ? error.message : fallback);
  };

  const resetForm = () => {
    setEditing(null);
    setOwnerCode('');
    setName('');
    setNote('');
  };

  const save = async () => {
    const code = ownerCode.trim();
    const nextName = name.trim();
    if (!editing && !nextName && !code) {
      message.error('编码或名称至少填一个');
      return;
    }
    if (editing && !nextName) {
      message.error('名称要填');
      return;
    }
    try {
      if (editing) {
        await update.mutateAsync({
          ownerCode: editing,
          body: { name: nextName, note: note.trim() },
        });
        message.success(`${editing} 已更新`);
      } else {
        const created = await create.mutateAsync({
          ...(code ? { ownerCode: code } : {}),
          ...(nextName ? { name: nextName } : {}),
          ...(filled(note) ? { note: filled(note) } : {}),
        });
        message.success(`${created.ownerCode} 已建档`);
      }
      resetForm();
    } catch (error) {
      fail(error, '保存失败');
    }
  };

  const toggleArchive = async (row: Owner) => {
    const archived = row.status !== 'archived';
    try {
      await archive.mutateAsync({ ownerCode: row.ownerCode, archived });
      message.success(archived ? `${row.ownerCode} 已归档` : `${row.ownerCode} 已恢复`);
    } catch (error) {
      fail(error, '归档失败');
    }
  };

  const submitAssign = async () => {
    const sku = skuCode.trim();
    if (!sku || quantity == null || quantity <= 0 || !toOwnerCode) {
      message.error('商品、数量和划入货主要填');
      return;
    }
    try {
      const result = await assign.mutateAsync({
        skuCode: sku,
        quantity,
        toOwnerCode,
        ...(fromOwnerCode ? { fromOwnerCode } : {}),
        ...(filled(locationCode) ? { locationCode: filled(locationCode) } : {}),
        ...(filled(batchNo) ? { batchNo: filled(batchNo) } : {}),
      });
      message.success(`已把 ${result.quantity} 划给 ${result.toOwnerCode}`);
    } catch (error) {
      fail(error, '划转失败');
    }
  };

  const active = (owners.data ?? []).filter((row) => row.status !== 'archived');
  const columns: ColumnsType<Owner> = [
    { title: '编码', dataIndex: 'ownerCode', key: 'ownerCode', onCell: monoCell },
    { title: '名称', dataIndex: 'name', key: 'name' },
    { title: '备注', dataIndex: 'note', key: 'note', render: (value: string | null) => value ?? '-' },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 80,
      render: (value: Owner['status']) => (value === 'archived' ? '已归档' : '在用'),
    },
    {
      title: '操作',
      key: 'edit',
      width: 140,
      render: (_, row) => (
        <>
          <Button
            size="small"
            onClick={() => {
              setEditing(row.ownerCode);
              setOwnerCode(row.ownerCode);
              setName(row.name);
              setNote(row.note ?? '');
            }}
          >
            修改
          </Button>
          <Button size="small" style={{ marginLeft: 8 }} onClick={() => void toggleArchive(row)}>
            {row.status === 'archived' ? '恢复' : '归档'}
          </Button>
        </>
      ),
    },
  ];

  return (
    <div className="app-fill list-page" style={{ display: 'flex', flexDirection: 'column', gap: 16, flex: 1, minHeight: 0 }}>
      <PageHeader
        title="货主"
        subtitle="库存、单据和冻结按货主分开。启用前已经在库的货是未归属，划转后才能按货主出库。"
      />
      {!enabled ? (
        <Alert type="info" showIcon message="多货主已关闭。重新启用后才能维护货主。已有的分货主库存会留在原货主名下。" />
      ) : (
        <>
          <Card className="list-card" title={editing ? `修改 ${editing}` : '新建货主'}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Input
                aria-label="货主编码"
                placeholder="编码，可留空"
                value={ownerCode}
                disabled={editing !== null}
                onChange={(event) => setOwnerCode(event.target.value)}
                style={{ width: 160 }}
              />
              <Input
                aria-label="货主名称"
                placeholder="名称"
                value={name}
                onChange={(event) => setName(event.target.value)}
                style={{ width: 180 }}
              />
              <Input
                aria-label="货主备注"
                placeholder="备注"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                style={{ width: 220 }}
              />
              <Button type="primary" loading={create.isPending || update.isPending} onClick={() => void save()}>
                {editing ? '保存' : '建档'}
              </Button>
              {editing ? <Button onClick={resetForm}>取消</Button> : null}
            </div>
          </Card>
          <Card className="list-card">
            <Table<Owner>
              rowKey="id"
              columns={columns}
              dataSource={owners.data ?? []}
              loading={owners.isLoading}
              pagination={pagination}
              locale={{ emptyText: '还没有货主。上面建档之后，开单和调整都要选货主。' }}
            />
          </Card>
          <Card className="list-card" title="把未归属库存划给货主">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Input
                aria-label="划转商品"
                placeholder="商品编码"
                value={skuCode}
                onChange={(event) => setSkuCode(event.target.value)}
                style={{ width: 140 }}
              />
              <InputNumber
                aria-label="划转数量"
                min={0.001}
                precision={3}
                placeholder="数量"
                value={quantity}
                onChange={(value) => setQuantity(typeof value === 'number' ? value : null)}
                style={{ width: 120 }}
              />
              <Select
                aria-label="划出货主"
                allowClear
                placeholder="划出，空着是未归属"
                value={fromOwnerCode}
                onChange={(value) => setFromOwnerCode(value)}
                options={active.map((row) => ({ value: row.ownerCode, label: `${row.ownerCode} · ${row.name}` }))}
                style={{ width: 180 }}
              />
              <Select
                aria-label="划入货主"
                placeholder="划入货主"
                value={toOwnerCode}
                onChange={(value) => setToOwnerCode(value)}
                options={active.map((row) => ({ value: row.ownerCode, label: `${row.ownerCode} · ${row.name}` }))}
                style={{ width: 180 }}
              />
              <Input
                aria-label="划转库位"
                placeholder="库位，可留空"
                value={locationCode}
                onChange={(event) => setLocationCode(event.target.value)}
                style={{ width: 140 }}
              />
              <Input
                aria-label="划转批次"
                placeholder="批次，可留空"
                value={batchNo}
                onChange={(event) => setBatchNo(event.target.value)}
                style={{ width: 140 }}
              />
              <Button loading={assign.isPending} onClick={() => void submitAssign()}>
                划转
              </Button>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
