import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, App as AntApp, Button, Card, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useBatch, useBatches, useCancelBatch, useCreateBatch, useOrders, usePickBatch, useProfileSnapshot } from '../api/hooks';
import { ApiError } from '../api/client';
import type { BatchDetail, BatchSummary, BatchWalkLine, Order } from '../api/client';
import PageHeader from '../components/PageHeader';
import { monoCell, useClientPagination } from '../components/table-style';
import { useAppNav } from '../app-nav';
import { fmtQty } from '../lib/format';
import { face } from '../theme';

const BATCH_STATE: Record<string, { text: string; color?: string }> = {
  open: { text: '待分播', color: 'processing' },
  picking: { text: '已放拣货', color: 'green' },
  canceled: { text: '已取消' },
};

const ORDER_STATE: Record<string, string> = {
  created: '已创建',
  pending_release: '待释放',
  released: '已释放',
  batched: '已分播',
  waved: '已组波',
  picking: '拣货中',
  picked: '已拣货',
  reviewed: '已复核',
  packed: '已打包',
  loaded: '已装车',
  shipped: '已发货',
  done: '完成',
  canceled: '已取消',
};

function placeLabel(code: string | undefined): string {
  return !code || code === 'DEFAULT' ? '默认库位' : code;
}

function batchLabel(code: string): string {
  return !code || code === 'DEFAULT' ? '未指定批次' : code;
}

/**
 * 分播页：把多张已创建或已释放的出库单按勾选顺序分到格口。
 * 开始分播后整批生成一张拣货单。和波次不能用在同一张单上。
 */
export default function SeedPage() {
  const pagination = useClientPagination();
  const { message, modal } = AntApp.useApp();
  const { navigate, takeInitialFilter } = useAppNav();
  const [hinted] = useState(() => takeInitialFilter()?.orderNo ?? '');
  const snapshot = useProfileSnapshot();
  const off = snapshot.data?.modules['module.batchpick']?.enabled === false;
  const releaseOn = snapshot.data?.modules['module.release']?.enabled === true;
  const pickingOn = snapshot.data?.modules['module.picking']?.enabled === true;
  const { data: orders, isLoading: ordersLoading } = useOrders('out');
  const { data: batches, isLoading: batchesLoading } = useBatches();
  const create = useCreateBatch();
  const pick = usePickBatch();
  const cancel = useCancelBatch();
  const [checked, setChecked] = useState<string[]>([]);
  const [selectedBatch, setSelectedBatch] = useState<string | null>(null);
  const detail = useBatch(selectedBatch);
  const appliedHint = useRef(false);

  const taken = useMemo(() => {
    const nos = new Set<string>();
    for (const batch of batches ?? []) {
      if (batch.state === 'canceled') continue;
      for (const orderNo of batch.orderNos) nos.add(orderNo);
    }
    return nos;
  }, [batches]);

  const waiting = useMemo(
    () =>
      (Array.isArray(orders) ? orders : []).filter(
        (order) => (order.state === 'created' || order.state === 'released') && !taken.has(order.orderNo),
      ),
    [orders, taken],
  );

  useEffect(() => {
    if (appliedHint.current || !hinted || !batches) return;
    appliedHint.current = true;
    const host = batches.find((batch) => batch.state !== 'canceled' && batch.orderNos.includes(hinted));
    if (host) {
      setSelectedBatch(host.batchNo);
      return;
    }
    setChecked((prev) => (prev.includes(hinted) ? prev : [...prev, hinted]));
  }, [hinted, batches]);

  const submit = async () => {
    if (checked.length === 0) return;
    try {
      const created = await create.mutateAsync({ orderNos: checked });
      message.success(`已组成分播 ${created.batchNo}，共 ${created.orderNos.length} 个格口`);
      setChecked([]);
      setSelectedBatch(created.batchNo);
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : `分播失败：${String(error)}`);
    }
  };

  const start = (batchNo: string) => {
    modal.confirm({
      title: `开始分播 ${batchNo}？`,
      content: '这一批的出库单会一起进入拣货中，并生成一张拣货单。拣货时按格口把货分开。库存按加总后的数量预检。',
      onOk: async () => {
        try {
          const released = await pick.mutateAsync(batchNo);
          message.success(`已生成拣货单 ${released.pickingNo}`);
          navigate('pickings', { pickingNo: released.pickingNo });
        } catch (error) {
          message.error(error instanceof ApiError ? error.message : `开始分播失败：${String(error)}`);
        }
      },
    });
  };

  const dismiss = (batchNo: string) => {
    modal.confirm({
      title: `取消分播 ${batchNo}？`,
      content: releaseOn
        ? '还停在已分播的出库单会回到已释放，可以重新勾选。'
        : '还停在已分播的出库单会回到已创建，可以重新勾选。',
      onOk: async () => {
        try {
          await cancel.mutateAsync(batchNo);
          message.success(`已取消分播 ${batchNo}`);
        } catch (error) {
          message.error(error instanceof ApiError ? error.message : `取消失败：${String(error)}`);
        }
      },
    });
  };

  const waitingColumns: ColumnsType<Order> = [
    { title: '单号', dataIndex: 'orderNo', onCell: monoCell },
    {
      title: '明细',
      render: (_, order) =>
        order.lines.map((line) => `${line.skuCode} ${fmtQty(line.quantity, line.unit)} @ ${placeLabel(line.locationCode)}`).join('，'),
    },
    {
      title: '客户',
      dataIndex: 'partnerName',
      render: (value: string | null) => value || '—',
    },
  ];

  const batchColumns: ColumnsType<BatchSummary> = [
    { title: '批次号', dataIndex: 'batchNo', onCell: monoCell },
    { title: '格口', dataIndex: 'binCount' },
    {
      title: '状态',
      dataIndex: 'state',
      render: (value: string) => {
        const tag = BATCH_STATE[value] ?? { text: value };
        return <Tag color={tag.color}>{tag.text}</Tag>;
      },
    },
    {
      title: '出库单',
      render: (_, batch) => batch.orderNos.join('、'),
    },
    {
      title: '拣货单',
      dataIndex: 'pickingNo',
      onCell: monoCell,
      render: (value: string | null) => value || '—',
    },
  ];

  const walkColumns: ColumnsType<BatchWalkLine> = [
    { title: '库位', dataIndex: 'locationCode', render: (value: string) => placeLabel(value) },
    {
      title: '商品',
      render: (_, line) => `${line.skuCode} ${line.skuName}`.trim(),
    },
    { title: '批次', dataIndex: 'batchNo', render: (value: string) => batchLabel(value) },
    { title: '合计', render: (_, line) => fmtQty(line.quantity, line.unit) },
    {
      title: '放入格口',
      render: (_, line) =>
        line.orders.map((part) => `格口 ${part.binNo} ${part.orderNo} ${fmtQty(part.quantity, line.unit)}`).join('、'),
    },
  ];

  const current: BatchDetail | undefined = detail.data;
  const allBatched = current?.orders.every((order) => order.state === 'batched') === true;
  const canPick = pickingOn && current?.state === 'open' && allBatched;
  const canCancel =
    current?.state === 'open' &&
    current.orders.every((order) => order.state === 'batched' || order.state === 'canceled');

  return (
    <div className="app-fill list-page" style={{ display: 'flex', flexDirection: 'column', gap: 16, flex: 1, minHeight: 0 }}>
      <PageHeader
        title="分播"
        subtitle="勾上要一起播种的出库单。勾选顺序就是格口顺序，拣货时按格口把货分开。同一张单不能再组进波次。"
      />
      {off ? (
        <Alert
          type="info"
          showIcon
          message="分播已关闭。新的出库单不再按格口分。已经分好的批次仍可开始分播或取消。"
        />
      ) : null}
      <Card
        title="待分播"
        extra={
          <Button type="primary" disabled={off || checked.length === 0} loading={create.isPending} onClick={() => void submit()}>
            组成分播{checked.length > 0 ? `（${checked.length}）` : ''}
          </Button>
        }
      >
        <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
          先勾的是格口 1。一张单也可以单独占一个格口。已经在波次里的单不会出现在这里。
        </Typography.Paragraph>
        <Table
          rowKey="orderNo"
          size="small"
          loading={ordersLoading || batchesLoading}
          dataSource={waiting}
          columns={waitingColumns}
          pagination={pagination}
          rowSelection={{
            selectedRowKeys: checked,
            onChange: (keys) => setChecked(keys.map(String)),
            getCheckboxProps: () => ({ disabled: off }),
          }}
          locale={{ emptyText: releaseOn ? '没有已释放、还没分播的出库单' : '没有待分播的出库单' }}
        />
      </Card>
      <Card title="分播批次">
        <Table
          rowKey="batchNo"
          size="small"
          loading={batchesLoading}
          dataSource={batches ?? []}
          columns={batchColumns}
          pagination={pagination}
          onRow={(batch) => ({
            onClick: () => setSelectedBatch(batch.batchNo),
            style: {
              cursor: 'pointer',
              background: batch.batchNo === selectedBatch ? face.raised : undefined,
              boxShadow: batch.batchNo === selectedBatch ? `inset 3px 0 0 ${face.amber}` : undefined,
            },
          })}
          locale={{ emptyText: '还没有分播批次' }}
        />
      </Card>
      {selectedBatch ? (
        <Card
          title={current ? `分播 ${current.batchNo}` : selectedBatch}
          loading={detail.isLoading}
          extra={
            current ? (
              <span>
                {current.pickingNo ? (
                  <Button size="small" style={{ marginRight: 8 }} onClick={() => navigate('pickings', { pickingNo: current.pickingNo! })}>
                    打开拣货单
                  </Button>
                ) : null}
                {canPick ? (
                  <Button size="small" type="primary" style={{ marginRight: 8 }} loading={pick.isPending} onClick={() => start(current.batchNo)}>
                    开始分播
                  </Button>
                ) : null}
                {canCancel ? (
                  <Button size="small" danger loading={cancel.isPending} onClick={() => dismiss(current.batchNo)}>
                    取消分播
                  </Button>
                ) : null}
              </span>
            ) : null
          }
        >
          {current ? (
            <>
              <Typography.Paragraph type="secondary">
                先按库位拣出合计，再按格口放下。格口号是组批时的勾选顺序。
                {pickingOn
                  ? '点「开始分播」会把这些单放进同一张拣货单。'
                  : '拣货关着。按这张清单分完后，回各张出库单继续往后做。'}
              </Typography.Paragraph>
              <Typography.Title level={5}>格口</Typography.Title>
              <Table
                rowKey="orderNo"
                size="small"
                pagination={false}
                dataSource={[...current.orders].sort((a, b) => a.binNo - b.binNo)}
                columns={[
                  { title: '格口', dataIndex: 'binNo', width: 80 },
                  { title: '单号', dataIndex: 'orderNo', onCell: monoCell },
                  { title: '状态', dataIndex: 'state', render: (value: string) => ORDER_STATE[value] ?? value },
                  { title: '客户', dataIndex: 'partnerName', render: (value: string | null) => value || '—' },
                ]}
              />
              <Typography.Title level={5}>按库位拣</Typography.Title>
              <Table
                rowKey={(line) => `${line.locationCode}:${line.skuCode}:${line.batchNo}`}
                size="small"
                dataSource={current.walk}
                columns={walkColumns}
                pagination={false}
                locale={{ emptyText: '这一批没有还要拣的货' }}
              />
            </>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
