import { useEffect, useState } from 'react';
import { App as AntApp, InputNumber, Modal, Select, Typography } from 'antd';
import { ApiError } from '../api/client';
import type { Sku } from '../api/client';
import { useGs1Bind } from '../api/hooks';

/**
 * 扫到还没登记的 GTIN。选商品和每码件数后登记，登记完由调用方再解析一次。
 */
export default function Gs1FreshModal({
  gtin,
  skus,
  onClose,
  onBound,
}: {
  gtin: string | null;
  skus: readonly Sku[];
  onClose: () => void;
  onBound: () => void;
}) {
  const { message } = AntApp.useApp();
  const bind = useGs1Bind();
  const [skuCode, setSkuCode] = useState<string | undefined>();
  const [qtyPerCode, setQtyPerCode] = useState<number>(1);

  useEffect(() => {
    setSkuCode(undefined);
    setQtyPerCode(1);
  }, [gtin]);

  return (
    <Modal
      title="新码"
      open={gtin != null}
      okText="登记"
      cancelText="取消"
      confirmLoading={bind.isPending}
      onCancel={onClose}
      onOk={() => {
        if (!gtin || !skuCode) {
          message.warning('先选商品');
          return;
        }
        bind.mutate(
          { skuCode, gtin, qtyPerCode },
          {
            onSuccess: () => {
              message.success(`${gtin} 已登记到 ${skuCode}`);
              onBound();
            },
            onError: (err) => message.error(err instanceof ApiError ? err.message : '登记失败'),
          },
        );
      }}
    >
      <Typography.Paragraph>
        GTIN {gtin} 还没登记。选一个商品。每码件数是扫一次折多少基本单位。
      </Typography.Paragraph>
      <Select
        showSearch
        placeholder="选择商品"
        style={{ width: '100%', marginBottom: 12 }}
        value={skuCode}
        onChange={setSkuCode}
        optionFilterProp="label"
        options={skus.map((sku) => ({ value: sku.skuCode, label: `${sku.skuCode} ${sku.name}` }))}
      />
      <InputNumber
        min={0.001}
        style={{ width: '100%' }}
        value={qtyPerCode}
        addonBefore="每码件数"
        onChange={(value) => setQtyPerCode(typeof value === 'number' ? value : 1)}
      />
    </Modal>
  );
}
