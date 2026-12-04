import { useState } from 'react';
import { Button, Modal, Tag, Typography } from 'antd';
import type { ProposeResponse } from '../api/profile-api';
import { humanizeImpact } from '../lib/module-present';

/**
 * 生效后才写入，撤销则放弃这次提议。
 * 规则页和流程页用弹窗。模块、打印、对接、模板仍贴在被改的那一块旁边。
 */

const STYLE = `
.change-confirm {
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: 8px;
  background: #f6ffed;
  border: 1px solid #b7eb8f;
}
.change-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
}
.change-confirm-items {
  margin: 8px 0 0;
  padding-left: 18px;
}
`;

export default function ChangeConfirm({
  text,
  report,
  confirming,
  onDismiss,
  onApply,
  nameOf,
  applyDisabled = false,
  dialog = false,
}: {
  text: string;
  report: ProposeResponse['report'] | undefined;
  confirming: boolean;
  onDismiss: () => void;
  onApply: () => void;
  nameOf: (id: string) => string;
  applyDisabled?: boolean;
  /** 规则和流程：弹窗里确认，不在当前卡片上贴确认条 */
  dialog?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const body = (
    <>
      <style>{STYLE}</style>
      <Typography.Paragraph style={{ marginBottom: 0, fontSize: dialog ? 16 : undefined }}>{text}</Typography.Paragraph>
      <div className="change-confirm-actions">
        {report ? (
          <Button type="link" onClick={() => setOpen((value) => !value)} disabled={confirming}>
            {open ? '收起细节' : '查看细节'}
          </Button>
        ) : null}
        <Button onClick={onDismiss} disabled={confirming}>
          撤销
        </Button>
        <Button type="primary" loading={confirming} disabled={!report || applyDisabled} onClick={onApply}>
          生效
        </Button>
      </div>
      {open && report ? (
        <>
          <Typography.Paragraph type="secondary" style={{ margin: '8px 0 0' }}>
            {humanizeImpact(report.summary, nameOf)}
          </Typography.Paragraph>
          <ul className="change-confirm-items">
            {report.items.map((item, index) => (
              <li key={`${item.kind}-${index}`}>
                <Tag color={item.severity === 'warning' ? 'orange' : 'blue'} bordered={false}>
                  {item.severity === 'warning' ? '注意' : '变更'}
                </Tag>
                {humanizeImpact(item.description, nameOf)}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
  if (dialog) {
    return (
      <Modal
        title="请确认这次修改"
        open
        footer={null}
        width={520}
        destroyOnHidden
        maskClosable={false}
        closable={false}
        keyboard={false}
      >
        {body}
      </Modal>
    );
  }
  return (
    <div className="change-confirm" role="region" aria-label="确认这次修改">
      {body}
    </div>
  );
}
