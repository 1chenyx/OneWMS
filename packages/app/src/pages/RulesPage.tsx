import { Alert, Card, Radio, Switch } from 'antd';
import PageHeader from '../components/PageHeader';
import { presentOf } from '../lib/module-present';
import { useProfileCatalog, useProfileSnapshot } from '../api/hooks';
import ChangeConfirm from './ChangeConfirm';
import NumberingRulesCard from './NumberingRulesCard';
import ZoneKindRulesCard from './ZoneKindRulesCard';
import { useNumberingRules } from './use-numbering-rules';
import { useZoneKindRules } from './use-zone-kind-rules';
import {
  ALLOCATION_LABEL,
  allocationResult,
  expiredResult,
  readAllocation,
  readBlockExpired,
  readSpecified,
  specifiedResult,
  useOutboundRules,
  type AllocationRule,
  type OutboundRuleDraft,
  type SpecifiedRule,
} from './use-outbound-rules';

/**
 * 规则。出库怎么扣、各处编号怎么编，都在这里定。
 * 库区打开时，这里再选这个工作区启用哪些分类。
 * 出库单不再另选批次怎么扣，也不另选写了的批次、库位能不能换。
 */

const PAGE_STYLE = `
.rules-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
  flex: 1;
  min-height: 0;
  width: 100%;
}
.rules-body {
  max-width: 880px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.outbound-rules,
.zone-kind-rules {
  padding: 14px 16px;
  border: 1px solid #f0f0f0;
  border-radius: 10px;
  background: #fff;
}
.outbound-rules h3,
.zone-kind-rules h3 {
  margin: 0;
  font-size: 16px;
}
.rules-note {
  margin: 4px 0 12px;
  color: rgba(0, 0, 0, 0.45);
  font-size: 13px;
}
.rules-label {
  margin-bottom: 4px;
  font-weight: 500;
}
.rules-help {
  margin: 0 0 8px;
  color: rgba(0, 0, 0, 0.55);
  font-size: 13px;
  line-height: 1.55;
}
.rules-options {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.rules-options .ant-radio-wrapper {
  align-items: flex-start;
  height: auto;
  line-height: 1.5;
}
.rules-options .ant-radio {
  align-self: flex-start;
  margin-top: 3px;
}
.rules-choice {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.rules-choice-help {
  color: rgba(0, 0, 0, 0.55);
  font-size: 12px;
  font-weight: 400;
  line-height: 1.5;
  white-space: normal;
}
.rules-switch {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 14px;
}
.rules-switch .ant-switch {
  margin-top: 3px;
}
`;

export default function RulesPage() {
  const snapshot = useProfileSnapshot();
  const catalog = useProfileCatalog();
  const outbound = useOutboundRules();
  const numbering = useNumberingRules();
  const zoneKinds = useZoneKindRules();
  const nameOf = (id: string) => catalog.data?.modules.find((item) => item.id === id)?.name ?? presentOf(id).name;
  const settings = snapshot.data?.modules['core.wms']?.settings;
  const zoneOn = snapshot.data?.modules['module.zone']?.enabled === true;
  const subtitle = zoneOn
    ? '出库怎么扣、各处编号怎么编、库区用哪些分类，都在这里定。确认后才生效。'
    : '出库怎么扣、各处编号怎么编，都在这里定。确认后才生效。';

  return (
    <div className="rules-page">
      <style>{PAGE_STYLE}</style>
      <PageHeader title="规则" subtitle={subtitle} />
      {snapshot.isError ? (
        <Alert type="error" showIcon message="读不到规则配置" />
      ) : snapshot.isLoading || !snapshot.data ? (
        <Card loading />
      ) : (
        <div className="rules-body">
          <OutboundRulesCard
            settings={settings}
            rules={outbound}
            locked={numbering.busy || zoneKinds.busy}
            nameOf={nameOf}
          />
          {zoneOn ? (
            <ZoneKindRulesCard
              settings={snapshot.data.modules['module.zone']?.settings}
              rules={zoneKinds}
              locked={outbound.busy || numbering.busy}
              nameOf={nameOf}
            />
          ) : null}
          <NumberingRulesCard
            settings={settings}
            rules={numbering}
            locked={outbound.busy || zoneKinds.busy}
            nameOf={nameOf}
          />
        </div>
      )}
    </div>
  );
}

function OutboundRulesCard({
  settings,
  rules,
  locked,
  nameOf,
}: {
  settings: Record<string, unknown> | undefined;
  rules: ReturnType<typeof useOutboundRules>;
  locked: boolean;
  nameOf: (id: string) => string;
}) {
  const savedAllocation = readAllocation(settings);
  const savedExpired = readBlockExpired(settings);
  const savedBatch = readSpecified(settings, 'specifiedBatchConstraint');
  const savedLocation = readSpecified(settings, 'specifiedLocationConstraint');
  const allocation = rules.preview?.allocation ?? savedAllocation;
  const blockExpired = rules.preview?.blockExpired ?? savedExpired;
  const batchConstraint = rules.preview?.batchConstraint ?? savedBatch;
  const locationConstraint = rules.preview?.locationConstraint ?? savedLocation;
  const disabled = rules.busy || locked;
  const base = (): Omit<OutboundRuleDraft, 'place' | 'text'> => ({
    allocation: savedAllocation,
    blockExpired: savedExpired,
    batchConstraint: savedBatch,
    locationConstraint: savedLocation,
  });
  return (
    <div className="outbound-rules">
      <h3>出库规则</h3>
      <p className="rules-note">
        这些规则管整仓出库时怎么从库存里拿货。批次怎么扣只影响之后新建的单。过期能不能出、填了的批次和库位能不能换，下一次拣货或发货就按新的查，包括已经在做的单。
      </p>
      <div className="rules-label">批次怎么扣</div>
      <p className="rules-help">出库单没填批次时，从哪一批扣。已经拆好批次的旧单不动。</p>
      <Radio.Group
        name="outbound-allocation"
        aria-label="批次怎么扣"
        value={allocation}
        disabled={disabled}
        onChange={(event) => {
          const value = event.target.value as AllocationRule;
          if (value === (rules.preview?.allocation ?? savedAllocation)) return;
          void rules.start(
            {
              ...base(),
              allocation: value,
              place: 'outbound:allocation',
              text: allocationResult(value),
            },
            `出库改为${ALLOCATION_LABEL[value]}`,
            '/modules/core.wms/settings/defaultAllocation',
            value,
          );
        }}
      >
        <div className="rules-options">
          <Radio value="strict">
            <Choice name="严格桶" help="没写批次时只扣默认批次。别的批次不会被自动拿走。适合不区分批次、只记一堆数量的货。" />
          </Radio>
          <Radio value="fifo">
            <Choice name="先进先出" help="先入库的批次先扣，不管哪天到期。适合要先出旧货、但不看保质期。" />
          </Radio>
          <Radio value="fefo">
            <Choice name="先到期先出" help="先扣快过期的。没写效期的放在最后。适合有保质期的货。" />
          </Radio>
        </div>
      </Radio.Group>
      <div className="rules-switch">
        <Switch
          aria-label="过期批次不能出"
          checked={blockExpired}
          disabled={disabled}
          onChange={(on) => {
            void rules.start(
              {
                ...base(),
                blockExpired: on,
                place: 'outbound:expired',
                text: expiredResult(on),
              },
              on ? '打开过期批次拦截' : '关掉过期批次拦截',
              '/modules/core.wms/settings/blockExpiredOutbound',
              on,
            );
          }}
        />
        <div>
          <div className="rules-label">过期批次不能出</div>
          <p className="rules-help">
            效期早于今天的批次不能拣、不能发。今天到期的还能出。没写效期的不算过期。关掉之后，过期的也能出。
          </p>
        </div>
      </div>
      <SpecifiedChoice
        name="outbound-batch"
        label="写了批次之后"
        help="只有明细里填了批次才看这条。没填的仍按上面的扣法。序列号商品和退货单始终不能换批次。"
        group="指定批次"
        value={batchConstraint}
        disabled={disabled}
        onChange={(value) => {
          void rules.start(
            {
              ...base(),
              batchConstraint: value,
              place: 'outbound:batch',
              text: specifiedResult('批次', value),
            },
            value === 'lock' ? '指定批次改为不能换' : '指定批次改为可以换',
            '/modules/core.wms/settings/specifiedBatchConstraint',
            value,
          );
        }}
      />
      <SpecifiedChoice
        name="outbound-location"
        label="写了库位之后"
        help="只有明细里填了库位才看这条。没填的，拣货自己选库位。序列号商品始终不能换库位。"
        group="指定库位"
        value={locationConstraint}
        disabled={disabled}
        onChange={(value) => {
          void rules.start(
            {
              ...base(),
              locationConstraint: value,
              place: 'outbound:location',
              text: specifiedResult('库位', value),
            },
            value === 'lock' ? '指定库位改为不能换' : '指定库位改为可以换',
            '/modules/core.wms/settings/specifiedLocationConstraint',
            value,
          );
        }}
      />
      {rules.preview ? (
        <ChangeConfirm
          dialog
          text={rules.preview.text}
          report={rules.report}
          confirming={rules.confirming}
          onDismiss={rules.dismiss}
          onApply={() => void rules.apply()}
          nameOf={nameOf}
        />
      ) : null}
    </div>
  );
}

function SpecifiedChoice({
  name,
  label,
  help,
  group,
  value,
  disabled,
  onChange,
}: {
  name: string;
  label: string;
  help: string;
  group: string;
  value: SpecifiedRule;
  disabled: boolean;
  onChange: (value: SpecifiedRule) => void;
}) {
  const noun = group === '指定批次' ? '批次' : '库位';
  return (
    <div style={{ marginTop: 14 }}>
      <div className="rules-label">{label}</div>
      <p className="rules-help">{help}</p>
      <Radio.Group
        name={name}
        aria-label={group}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as SpecifiedRule)}
      >
        <div className="rules-options">
          <Radio value="prefer">
            <Choice name={`${group}可以换`} help={`拣货时这个${noun}不够，可以改成别的${noun}。`} />
          </Radio>
          <Radio value="lock">
            <Choice name={`${group}不能换`} help={`只能按单据上写的${noun}出。不够就做不成，不能改。`} />
          </Radio>
        </div>
      </Radio.Group>
    </div>
  );
}

function Choice({ name, help }: { name: string; help: string }) {
  return (
    <span className="rules-choice">
      <span>{name}</span>
      <span className="rules-choice-help">{help}</span>
    </span>
  );
}
