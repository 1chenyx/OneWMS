import { useEffect, useState } from 'react';
import { App as AntApp, Button, Card, Input, InputNumber, Space, Typography } from 'antd';
import { useCartons, useSaveCartons } from '../api/hooks';
import { api, ApiError } from '../api/client';
import type { Order } from '../api/client';

/**
 * 打包页上的纸箱型号。推荐只在设置打开后、点某一张单时才请求。
 * 匹配是体积加上每一件的长宽高，不是三维装箱。没有开关，打开建议要走配置确认。
 */

interface Draft {
  key: string;
  code: string;
  name: string;
  l: number | null;
  w: number | null;
  h: number | null;
}

let draftSeq = 0;

function nextKey(): string {
  draftSeq += 1;
  return `carton-${draftSeq}`;
}

export default function CartonDesk({ orders, suggestOn }: { orders: Order[]; suggestOn: boolean }) {
  const { message } = AntApp.useApp();
  const cartons = useCartons();
  const save = useSaveCartons();
  const [rows, setRows] = useState<Draft[] | null>(null);
  const [hints, setHints] = useState<Record<string, string>>({});
  const [pendingNo, setPendingNo] = useState<string | null>(null);
  const signature = cartons.data
    ? cartons.data.map((carton) => `${carton.cartonCode}|${carton.name}|${carton.lengthMm}|${carton.widthMm}|${carton.heightMm}`).join('\n')
    : null;

  useEffect(() => {
    if (!cartons.data) return;
    setRows(
      cartons.data.map((carton) => ({
        key: carton.cartonCode,
        code: carton.cartonCode,
        name: carton.name,
        l: carton.lengthMm,
        w: carton.widthMm,
        h: carton.heightMm,
      })),
    );
  }, [signature]);

  const update = (key: string, patch: Partial<Draft>) => {
    setRows((prev) => (prev ?? []).map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  const persist = (next: Draft[]) => {
    save.mutate(
      {
        cartons: next.map((row) => ({
          code: row.code.trim(),
          name: row.name.trim(),
          l: row.l,
          w: row.w,
          h: row.h,
        })),
      },
      {
        onSuccess: () => message.success(next.length === 0 ? '纸箱已清空' : '纸箱已保存'),
        onError: (err) => message.error(err instanceof ApiError ? err.message : '保存失败'),
      },
    );
  };

  const recommend = async (order: Order) => {
    setPendingNo(order.orderNo);
    try {
      const result = await api.packagingSuggest({
        lines: order.lines.map((line) => ({ skuCode: line.skuCode, quantity: line.quantity })),
      });
      const text = result.suggested
        ? `${result.suggested.name}（${result.suggested.cartonCode}，${result.suggested.lengthMm}×${result.suggested.widthMm}×${result.suggested.heightMm} 毫米）`
        : (result.reason ?? '没有推荐');
      setHints((prev) => ({ ...prev, [order.orderNo]: text }));
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : '推荐失败');
    } finally {
      setPendingNo(null);
    }
  };

  return (
    <Card size="small" title="纸箱型号">
      <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
        按体积和每一件的长宽高做简单匹配，不是三维装箱。只给建议，不拦打包。长宽高是毫米。
      </Typography.Paragraph>
      {cartons.isError ? (
        <Typography.Text type="danger">
          {cartons.error instanceof Error ? cartons.error.message : '纸箱读取失败'}
        </Typography.Text>
      ) : cartons.isLoading || rows === null ? (
        <Typography.Text type="secondary">正在读取纸箱</Typography.Text>
      ) : (
        <Space direction="vertical" size={8} style={{ display: 'flex' }}>
          {rows.length === 0 ? <Typography.Text type="secondary">还没有纸箱型号。</Typography.Text> : null}
          {rows.map((row) => (
            <Space key={row.key} wrap>
              <Input
                aria-label="纸箱编码"
                value={row.code}
                placeholder="编码"
                style={{ width: 120 }}
                onChange={(event) => update(row.key, { code: event.target.value })}
              />
              <Input
                aria-label="纸箱名称"
                value={row.name}
                placeholder="名称"
                style={{ width: 140 }}
                onChange={(event) => update(row.key, { name: event.target.value })}
              />
              <InputNumber
                aria-label="纸箱长"
                value={row.l}
                min={1}
                precision={0}
                placeholder="长"
                style={{ width: 88 }}
                onChange={(value) => update(row.key, { l: typeof value === 'number' ? value : null })}
              />
              <InputNumber
                aria-label="纸箱宽"
                value={row.w}
                min={1}
                precision={0}
                placeholder="宽"
                style={{ width: 88 }}
                onChange={(value) => update(row.key, { w: typeof value === 'number' ? value : null })}
              />
              <InputNumber
                aria-label="纸箱高"
                value={row.h}
                min={1}
                precision={0}
                placeholder="高"
                style={{ width: 88 }}
                onChange={(value) => update(row.key, { h: typeof value === 'number' ? value : null })}
              />
              <Button htmlType="button" onClick={() => setRows(rows.filter((item) => item.key !== row.key))}>
                去掉
              </Button>
            </Space>
          ))}
          <Space wrap>
            <Button
              htmlType="button"
              onClick={() => setRows([...rows, { key: nextKey(), code: '', name: '', l: null, w: null, h: null }])}
            >
              添加纸箱
            </Button>
            <Button htmlType="button" type="primary" loading={save.isPending} onClick={() => persist(rows)}>
              保存纸箱型号
            </Button>
            <Button htmlType="button" onClick={() => persist([])}>
              清空
            </Button>
          </Space>
        </Space>
      )}
      {suggestOn ? (
        <div style={{ marginTop: 12 }}>
          {orders.length === 0 ? (
            <Typography.Text type="secondary">现在没有待打包的单。</Typography.Text>
          ) : (
            <Space direction="vertical" size={8} style={{ display: 'flex' }}>
              {orders.map((order) => (
                <Space key={order.orderNo} wrap>
                  <Typography.Text code>{order.orderNo}</Typography.Text>
                  <Button
                    htmlType="button"
                    aria-label={`推荐 ${order.orderNo}`}
                    loading={pendingNo === order.orderNo}
                    onClick={() => void recommend(order)}
                  >
                    推荐
                  </Button>
                  {hints[order.orderNo] ? <span>{hints[order.orderNo]}</span> : null}
                </Space>
              ))}
            </Space>
          )}
        </div>
      ) : (
        <Typography.Paragraph type="secondary" style={{ margin: '12px 0 0' }}>
          纸箱推荐没打开。打开要走配置确认，路径 /modules/module.packaging/settings/suggestCarton。
        </Typography.Paragraph>
      )}
    </Card>
  );
}
