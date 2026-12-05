import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App as AntApp, Input, InputNumber, Modal, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { api } from '../api/client';
import type { ReplenishmentSuggestion } from '../api/client';
import { useDraftNumber } from './use-seeded-code';
import { fmtQty } from '../lib/format';
import { monoCell, numCell, useClientPagination } from './table-style';

/**
 * 按缺口生成一张普通入库单（module.replenish）。
 * 建议只在弹窗打开时拉，库存页本身仍只显示低库存预警。
 */
export default function ReplenishModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pagination = useClientPagination();
  const { message } = AntApp.useApp();
  const queryClient = useQueryClient();
  const suggestions = useQuery({
    queryKey: ['replenishment'],
    queryFn: () => api.replenishment(),
    enabled: open,
  });
  const [picked, setPicked] = useState<string[] | null>(null);
  const [qtyBySku, setQtyBySku] = useState<Record<string, number>>({});
  const orderNoDraft = useDraftNumber(open ? 'order.in' : null);
  const create = useMutation({
    mutationFn: (input: { lines: { skuCode: string; quantity: number }[]; orderNo?: string }) =>
      api.createReplenishment({
        lines: input.lines,
        ...(input.orderNo ? { orderNo: input.orderNo } : {}),
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['replenishment'] });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['numbering'] });
      message.success(`已开入库单 ${created.orderNo}，这是一张普通入库单，收货后才会加库存`);
      onClose();
    },
    onError: (error: unknown) => {
      message.error(error instanceof Error ? error.message : String(error));
    },
  });

  useEffect(() => {
    if (!open) {
      setPicked(null);
      setQtyBySku({});
    }
  }, [open]);

  const rows = suggestions.data ?? [];
  const selected = picked ?? rows.map((row) => row.skuCode);
  const qtyOf = (row: ReplenishmentSuggestion) => qtyBySku[row.skuCode] ?? row.suggestedQty;

  const submit = () => {
    if (suggestions.isLoading || suggestions.isError) return;
    if (selected.length === 0) {
      message.warning('请至少选择一个商品');
      return;
    }
    const orderNo = orderNoDraft.value.trim();
    create.mutate({
      lines: rows
        .filter((row) => selected.includes(row.skuCode))
        .map((row) => ({ skuCode: row.skuCode, quantity: qtyOf(row) })),
      ...(orderNo ? { orderNo } : {}),
    });
  };

  const columns: ColumnsType<ReplenishmentSuggestion> = [
    { title: '编码', dataIndex: 'skuCode', key: 'skuCode', onCell: monoCell },
    { title: '名称', dataIndex: 'name', key: 'name' },
    {
      title: '可用',
      dataIndex: 'available',
      key: 'available',
      align: 'right',
      onCell: numCell,
      render: (v: number, row) => fmtQty(v, row.unit),
    },
    {
      title: '安全库存',
      dataIndex: 'reorderPoint',
      key: 'reorderPoint',
      align: 'right',
      onCell: numCell,
      render: (v: number, row) => fmtQty(v, row.unit),
    },
    {
      title: '未收货',
      dataIndex: 'inboundOpen',
      key: 'inboundOpen',
      align: 'right',
      onCell: numCell,
      render: (v: number, row) => fmtQty(v, row.unit),
    },
    {
      title: '数量',
      dataIndex: 'suggestedQty',
      key: 'suggestedQty',
      align: 'right',
      width: 140,
      onCell: numCell,
      render: (_value: number, row) => (
        <InputNumber
          aria-label={`${row.skuCode} 数量`}
          min={0.001}
          max={row.suggestedQty}
          precision={3}
          value={qtyOf(row)}
          onChange={(value) => {
            if (typeof value !== 'number') return;
            setQtyBySku((prev) => ({ ...prev, [row.skuCode]: value }));
          }}
        />
      ),
    },
  ];

  return (
    <Modal
      title="按缺口开入库单"
      open={open}
      onCancel={onClose}
      onOk={submit}
      okText="开入库单"
      confirmLoading={create.isPending}
      okButtonProps={{ disabled: suggestions.isLoading || rows.length === 0 }}
      width={720}
      destroyOnHidden
    >
      <div style={{ marginBottom: 12, maxWidth: 360 }}>
        <Typography.Text>入库单号</Typography.Text>
        <Input
          aria-label="入库单号"
          style={{ marginTop: 4 }}
          placeholder="留空则按编号规则生成"
          value={orderNoDraft.value}
          onChange={(event) => orderNoDraft.onChange(event.target.value)}
        />
      </div>
      <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
        默认全选，可取消。数量可以改小，不能超过缺口。开出的是普通入库单，收货后才会加库存。
      </Typography.Paragraph>
      {suggestions.isError ? (
        <Typography.Text type="danger">
          {suggestions.error instanceof Error ? suggestions.error.message : '补货建议加载失败'}
        </Typography.Text>
      ) : null}
      {!suggestions.isLoading && !suggestions.isError && rows.length === 0 ? (
        <Typography.Text>
          没有缺口。没设安全库存，或还没收货的入库已经盖住缺口。要改账用库存调整；不看安全库存的进货，去入库单。
        </Typography.Text>
      ) : null}
      {rows.length > 0 ? (
        <Table<ReplenishmentSuggestion>
          rowKey="skuCode"
          size="small"
          pagination={pagination}
          columns={columns}
          dataSource={rows}
          rowSelection={{
            selectedRowKeys: selected,
            preserveSelectedRowKeys: true,
            onChange: (keys) => setPicked(keys.map(String)),
          }}
        />
      ) : null}
    </Modal>
  );
}
