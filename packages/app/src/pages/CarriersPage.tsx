import { useState } from 'react';
import { Alert, App as AntApp, Button, Card, Input, InputNumber, Select, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ApiError } from '../api/client';
import type { Carrier, Shipment } from '../api/client';
import {
  useAssignShipment,
  useCarriers,
  useCreateCarrier,
  useProfileSnapshot,
  useShipments,
  useShipShipment,
  useTrackShipment,
  useUpdateCarrier,
} from '../api/hooks';
import PageHeader from '../components/PageHeader';
import { monoCell, useClientPagination } from '../components/table-style';

const SERVICE_OPTIONS = [
  { value: 'express', label: '快递' },
  { value: 'line', label: '专线' },
  { value: 'pickup', label: '自提' },
] as const;

const NODE_OPTIONS = [
  { value: 'picked_up', label: '揽收' },
  { value: 'in_transit', label: '中转' },
  { value: 'signed', label: '签收' },
] as const;

type ServiceType = (typeof SERVICE_OPTIONS)[number]['value'];
type TrackNode = (typeof NODE_OPTIONS)[number]['value'];

function filled(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * 承运商档案、运单登记和轨迹。
 * 登记不改变出库单状态，方便装车前按承运商分车。发货登记才会推进到已发货。
 */
export default function CarriersPage() {
  const pagination = useClientPagination();
  const shipmentPagination = useClientPagination();
  const { message } = AntApp.useApp();
  const snapshot = useProfileSnapshot();
  const enabled = snapshot.data?.modules['module.carrier']?.enabled === true;
  const carriers = useCarriers(enabled);
  const shipments = useShipments(enabled);
  const create = useCreateCarrier();
  const update = useUpdateCarrier();
  const assign = useAssignShipment();
  const ship = useShipShipment();
  const track = useTrackShipment();

  const [carrierCode, setCarrierCode] = useState('');
  const [name, setName] = useState('');
  const [serviceType, setServiceType] = useState<ServiceType>('express');
  const [settlement, setSettlement] = useState('');
  const [contact, setContact] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState<string | null>(null);

  const [orderNo, setOrderNo] = useState('');
  const [shipmentCarrier, setShipmentCarrier] = useState<string | undefined>();
  const [waybillNo, setWaybillNo] = useState('');
  const [packageCount, setPackageCount] = useState<number | null>(null);
  const [grossWeight, setGrossWeight] = useState<number | null>(null);
  const [trackOrderNo, setTrackOrderNo] = useState('');
  const [node, setNode] = useState<TrackNode>('picked_up');
  const [trackNote, setTrackNote] = useState('');

  const fail = (error: unknown, fallback: string) => {
    message.error(error instanceof ApiError ? error.message : fallback);
  };

  const resetCarrierForm = () => {
    setEditing(null);
    setCarrierCode('');
    setName('');
    setServiceType('express');
    setSettlement('');
    setContact('');
    setPhone('');
    setNote('');
  };

  const saveCarrier = async () => {
    const code = carrierCode.trim();
    const nextName = name.trim();
    if (!code || !nextName) {
      message.error('编码和名称都要填');
      return;
    }
    const extras = {
      ...(filled(settlement) ? { settlement: filled(settlement) } : {}),
      ...(filled(contact) ? { contact: filled(contact) } : {}),
      ...(filled(phone) ? { phone: filled(phone) } : {}),
      ...(filled(note) ? { note: filled(note) } : {}),
    };
    try {
      if (editing) {
        await update.mutateAsync({ carrierCode: editing, body: { name: nextName, ...extras } });
        message.success(`${editing} 已更新`);
      } else {
        await create.mutateAsync({ carrierCode: code, name: nextName, serviceType, ...extras });
        message.success(`${code} 已建档`);
      }
      resetCarrierForm();
    } catch (error) {
      fail(error, '保存失败');
    }
  };

  const shipmentBody = () => {
    const no = orderNo.trim();
    return {
      orderNo: no,
      ...(shipmentCarrier ? { carrierCode: shipmentCarrier } : {}),
      ...(filled(waybillNo) ? { waybillNo: filled(waybillNo) } : {}),
      ...(packageCount != null ? { packageCount } : {}),
      ...(grossWeight != null ? { grossWeight } : {}),
    };
  };

  const submitShipment = async (mode: 'assign' | 'ship') => {
    const body = shipmentBody();
    if (!body.orderNo) {
      message.error('先填出库单号');
      return;
    }
    if (
      mode === 'assign' &&
      !body.carrierCode &&
      !body.waybillNo &&
      body.packageCount == null &&
      body.grossWeight == null
    ) {
      message.error('至少填承运商、运单号、件数或毛重');
      return;
    }
    try {
      if (mode === 'assign') await assign.mutateAsync(body);
      else await ship.mutateAsync(body);
      message.success(mode === 'assign' ? `${body.orderNo} 已登记运单` : `${body.orderNo} 已发货登记`);
    } catch (error) {
      fail(error, mode === 'assign' ? '登记失败' : '发货登记失败');
    }
  };

  const submitTrack = async () => {
    const no = trackOrderNo.trim();
    if (!no) {
      message.error('先填出库单号');
      return;
    }
    try {
      await track.mutateAsync({ orderNo: no, node, ...(filled(trackNote) ? { note: filled(trackNote) } : {}) });
      message.success(`${no} 已补轨迹`);
      setTrackNote('');
    } catch (error) {
      fail(error, '登记轨迹失败');
    }
  };

  const carrierColumns: ColumnsType<Carrier> = [
    { title: '编码', dataIndex: 'carrierCode', key: 'carrierCode', onCell: monoCell },
    { title: '名称', dataIndex: 'name', key: 'name' },
    { title: '种类', dataIndex: 'serviceLabel', key: 'serviceLabel', width: 80 },
    { title: '结算', dataIndex: 'settlement', key: 'settlement', render: (value: string | null) => value ?? '-' },
    { title: '联系人', dataIndex: 'contact', key: 'contact', render: (value: string | null) => value ?? '-' },
    { title: '电话', dataIndex: 'phone', key: 'phone', render: (value: string | null) => value ?? '-' },
    {
      title: '操作',
      key: 'edit',
      width: 80,
      render: (_, row) => (
        <Button
          size="small"
          onClick={() => {
            setEditing(row.carrierCode);
            setCarrierCode(row.carrierCode);
            setName(row.name);
            setServiceType(row.serviceType);
            setSettlement(row.settlement ?? '');
            setContact(row.contact ?? '');
            setPhone(row.phone ?? '');
            setNote(row.note ?? '');
          }}
        >
          修改
        </Button>
      ),
    },
  ];

  const shipmentColumns: ColumnsType<Shipment> = [
    { title: '出库单', dataIndex: 'orderNo', key: 'orderNo', onCell: monoCell },
    {
      title: '承运商',
      key: 'carrier',
      render: (_, row) => row.carrierName || row.carrierCode || <Typography.Text type="secondary">未登记</Typography.Text>,
    },
    { title: '运单号', dataIndex: 'waybillNo', key: 'waybillNo', onCell: monoCell, render: (value: string | null) => value ?? '-' },
    { title: '件数', dataIndex: 'packageCount', key: 'packageCount', width: 80, render: (value: number | null) => value ?? '-' },
    { title: '毛重', dataIndex: 'grossWeight', key: 'grossWeight', width: 80, render: (value: number | null) => value ?? '-' },
    {
      title: '轨迹',
      key: 'tracks',
      render: (_, row) =>
        row.tracks.length === 0 ? (
          <Typography.Text type="secondary">还没有</Typography.Text>
        ) : (
          row.tracks.map((item) => `${item.label}${item.note ? ` ${item.note}` : ''}`).join(' → ')
        ),
    },
  ];

  const carrierOptions = (carriers.data ?? []).map((row) => ({
    value: row.carrierCode,
    label: `${row.carrierCode} · ${row.name}`,
  }));

  return (
    <div className="app-fill list-page" style={{ display: 'flex', flexDirection: 'column', gap: 16, flex: 1, minHeight: 0 }}>
      <PageHeader
        title="承运商"
        subtitle="建快递、专线或自提档案。出库单可以先登记承运商，装车时按承运商分车。发货时再记运单号、件数和毛重，之后补揽收、中转和签收。"
      />
      {snapshot.data && !enabled ? (
        <Alert type="info" showIcon message="承运商已关闭。历史运单还在。重新启用后才能再登记。出库单仍可直接发货。" />
      ) : null}
      {enabled ? (
        <>
          <Card className="list-card" title={editing ? `修改 ${editing}` : '新建承运商'}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              <Input
                aria-label="承运商编码"
                placeholder="编码"
                value={carrierCode}
                disabled={editing != null}
                onChange={(event) => setCarrierCode(event.target.value)}
                style={{ width: 140 }}
              />
              <Input
                aria-label="承运商名称"
                placeholder="名称"
                value={name}
                onChange={(event) => setName(event.target.value)}
                style={{ width: 160 }}
              />
              <Select
                aria-label="服务类型"
                value={serviceType}
                disabled={editing != null}
                onChange={setServiceType}
                options={[...SERVICE_OPTIONS]}
                style={{ width: 120 }}
              />
              <Input
                aria-label="结算方式"
                placeholder="结算方式"
                value={settlement}
                onChange={(event) => setSettlement(event.target.value)}
                style={{ width: 120 }}
              />
              <Input
                aria-label="联系人"
                placeholder="联系人"
                value={contact}
                onChange={(event) => setContact(event.target.value)}
                style={{ width: 120 }}
              />
              <Input
                aria-label="电话"
                placeholder="电话"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                style={{ width: 140 }}
              />
              <Input
                aria-label="备注"
                placeholder="备注"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                style={{ width: 160 }}
              />
              <Button type="primary" loading={create.isPending || update.isPending} onClick={() => void saveCarrier()}>
                {editing ? '保存' : '建档'}
              </Button>
              {editing ? <Button onClick={resetCarrierForm}>取消</Button> : null}
            </div>
            {editing ? (
              <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
                种类创建后不能改。空白的联系信息这次不改。
              </Typography.Text>
            ) : null}
            <Table<Carrier>
              rowKey="carrierCode"
              loading={carriers.isLoading}
              columns={carrierColumns}
              dataSource={carriers.data ?? []}
              pagination={pagination}
            />
          </Card>
          <Card className="list-card" title="运单">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              <Input
                aria-label="出库单号"
                placeholder="出库单号"
                value={orderNo}
                onChange={(event) => setOrderNo(event.target.value)}
                style={{ width: 160 }}
              />
              <Select
                aria-label="登记承运商"
                allowClear
                placeholder="承运商"
                value={shipmentCarrier}
                onChange={setShipmentCarrier}
                options={carrierOptions}
                style={{ width: 180 }}
              />
              <Input
                aria-label="运单号"
                placeholder="运单号"
                value={waybillNo}
                onChange={(event) => setWaybillNo(event.target.value)}
                style={{ width: 160 }}
              />
              <InputNumber
                aria-label="件数"
                min={0}
                precision={0}
                placeholder="件数"
                value={packageCount}
                onChange={setPackageCount}
                style={{ width: 100 }}
              />
              <InputNumber
                aria-label="毛重"
                min={0}
                step={0.1}
                placeholder="毛重 kg"
                value={grossWeight}
                onChange={setGrossWeight}
                style={{ width: 120 }}
              />
              <Button loading={assign.isPending} onClick={() => void submitShipment('assign')}>
                登记运单
              </Button>
              <Button type="primary" loading={ship.isPending} onClick={() => void submitShipment('ship')}>
                发货登记
              </Button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              <Input
                aria-label="轨迹出库单号"
                placeholder="要补轨迹的出库单"
                value={trackOrderNo}
                onChange={(event) => setTrackOrderNo(event.target.value)}
                style={{ width: 180 }}
              />
              <Select aria-label="轨迹节点" value={node} onChange={setNode} options={[...NODE_OPTIONS]} style={{ width: 120 }} />
              <Input
                aria-label="轨迹备注"
                placeholder="备注，如中转站"
                value={trackNote}
                onChange={(event) => setTrackNote(event.target.value)}
                style={{ width: 180 }}
              />
              <Button loading={track.isPending} onClick={() => void submitTrack()}>
                补轨迹
              </Button>
            </div>
            <Table<Shipment>
              rowKey="orderNo"
              loading={shipments.isLoading}
              columns={shipmentColumns}
              dataSource={shipments.data ?? []}
              pagination={shipmentPagination}
            />
          </Card>
        </>
      ) : null}
    </div>
  );
}
