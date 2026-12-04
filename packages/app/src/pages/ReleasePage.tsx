import { Alert, App as AntApp, Button, Card, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ApiError } from '../api/client';
import type { ReleaseOrderView } from '../api/client';
import { useProfileSnapshot, useReleaseQueue, useReleaseRun } from '../api/hooks';
import PageHeader from '../components/PageHeader';
import { monoCell, useClientPagination } from '../components/table-style';

function gapText(row: ReleaseOrderView): string {
  return row.lines
    .filter((line) => line.short > 0)
    .map((line) => `${line.locationCode ? `${line.skuCode}（${line.locationCode}）` : line.skuCode} 还差 ${line.short}`)
    .join('；');
}

/**
 * 订单释放。看可用库存够不够发整张单，够了才放行。不占库存。
 * 模块关掉后不再给放行按钮。还在待释放的单由出库清单打开时放行。
 */
export default function ReleasePage() {
  const pagination = useClientPagination();
  const { message } = AntApp.useApp();
  const snapshot = useProfileSnapshot();
  const enabled = snapshot.data?.modules['module.release']?.enabled === true;
  const queue = useReleaseQueue(enabled);
  const run = useReleaseRun();

  const fail = (error: unknown) => {
    message.error(error instanceof ApiError ? error.message : '放行失败');
  };

  const releaseOne = async (orderNo: string) => {
    try {
      await run.mutateAsync({ orderNo });
      message.success(`已放行 ${orderNo}`);
    } catch (error) {
      fail(error);
    }
  };

  const releaseAll = async () => {
    try {
      const result = await run.mutateAsync({});
      if (result.released.length === 0) {
        message.info(result.skipped.length > 0 ? '没有够数的出库单' : '没有待释放的出库单');
        return;
      }
      const left = result.skipped.length > 0 ? `，${result.skipped.length} 张继续等` : '';
      message.success(`已放行 ${result.released.length} 张${left}`);
    } catch (error) {
      fail(error);
    }
  };

  const columns: ColumnsType<ReleaseOrderView> = [
    { title: '单号', dataIndex: 'orderNo', onCell: monoCell },
    { title: '优先级', dataIndex: 'priority', width: 88 },
    {
      title: '够不够发',
      render: (_, row) => (row.ok ? '够' : gapText(row)),
    },
    {
      title: '操作',
      width: 96,
      render: (_, row) => (
        <Button
          size="small"
          type="primary"
          ghost
          loading={run.isPending && run.variables?.orderNo === row.orderNo}
          onClick={() => void releaseOne(row.orderNo)}
        >
          放行
        </Button>
      ),
    },
  ];

  return (
    <div className="app-fill list-page" style={{ display: 'flex', flexDirection: 'column', gap: 16, flex: 1, minHeight: 0 }}>
      <PageHeader
        title="释放"
        subtitle="看可用库存够不够发整张单。够了点放行，变成已释放，才能组波或拣货。不够的整张留下，不拆行，也不占库存。"
        extra={
          enabled ? (
            <Button type="primary" loading={run.isPending && run.variables?.orderNo === undefined} onClick={() => void releaseAll()}>
              按优先级全部放行
            </Button>
          ) : null
        }
      />
      {enabled ? (
        <Card>
          <Table
            rowKey="orderNo"
            size="small"
            loading={queue.isLoading}
            dataSource={queue.data?.orders ?? []}
            columns={columns}
            pagination={pagination}
            locale={{ emptyText: '没有待释放的出库单' }}
          />
        </Card>
      ) : (
        <Alert
          type="info"
          showIcon
          message="订单释放已关闭。新的出库单不再等放行，建完就走后面的步骤。还在待释放的单会在打开出库单时自动放行。"
        />
      )}
    </div>
  );
}
