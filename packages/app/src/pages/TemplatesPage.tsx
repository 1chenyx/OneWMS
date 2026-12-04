import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, App as AntApp, Button, Card, Typography } from 'antd';
import { api, ApiError } from '../api/client';
import {
  useConfirmProposal,
  useConnection,
  usePlatformMe,
  usePlatformToken,
  useProfileCatalog,
  useProfileSnapshot,
  useProposeProfile,
  useRejectProposal,
  useTemplate,
  useTemplateOccupancy,
  useTemplates,
} from '../api/hooks';
import { useAppNav } from '../app-nav';
import PageHeader from '../components/PageHeader';
import { writePlatformToken } from '../lib/connection';
import { presentOf } from '../lib/module-present';
import { sessionCan } from '../lib/session';
import {
  TEMPLATE_CLASH_LINE,
  TEMPLATE_EXACT_LINE,
  TEMPLATE_UNKNOWN_LINE,
  localTemplateGate,
  planTemplate,
  templateApplyGate,
  templateApplyLabel,
  templateConfirmText,
} from '../lib/warehouse-template';
import ChangeConfirm from './ChangeConfirm';

/**
 * 模板市场。局域网读本机自带的官方模板。平台模式登录后读平台目录。
 * 应用到本仓：先把模块开关和参数对齐成模板，确认后才按文档新建仓库。编码冲突时不建仓库。
 */

const PAGE_STYLE = `
.tpl-page { display: flex; flex-direction: column; gap: 16px; flex: 1; min-height: 0; width: 100%; }
.tpl-list { max-width: 720px; display: flex; flex-direction: column; gap: 12px; }
.tpl-card { padding: 14px 16px; border: 1px solid #d6e4ff; border-radius: 10px; background: #fff; }
.tpl-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.tpl-name { font-weight: 500; font-size: 16px; }
.tpl-summary { margin: 8px 0 0; }
.tpl-meta { margin: 4px 0 0; color: rgba(0, 0, 0, 0.45); font-size: 13px; }
.tpl-plan { margin-top: 12px; display: flex; flex-direction: column; gap: 6px; }
.tpl-plan ul { margin: 0; padding-left: 18px; }
`;

export default function TemplatesPage() {
  const { navigate } = useAppNav();
  const { message } = AntApp.useApp();
  const connection = useConnection();
  const token = usePlatformToken();
  const platform = connection.data?.mode === 'platform';
  const templates = useTemplates(!connection.isLoading && !connection.isError && (!platform || !!token));
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!platform) return;
    const error = templates.error;
    if (error instanceof ApiError && error.status === 401) writePlatformToken(null);
  }, [platform, templates.error]);

  return (
    <div className="tpl-page">
      <style>{PAGE_STYLE}</style>
      <PageHeader
        title="模板市场"
        subtitle="下载仓库模板，应用到本仓。应用之后，模块开关和参数与模板一致：模板里开着的会打开，关着的会关掉，参数按模板整份写回。确认后才写入，然后新建仓库、库区和库位。"
      />
      {connection.isLoading ? (
        <Card loading />
      ) : connection.isError ? (
        <Alert type="error" showIcon message="读不到连接方式" />
      ) : platform && !token ? (
        <Alert
          type="info"
          showIcon
          message="还没登录平台"
          description="到「设置 → 设备」登录后就能下载。"
          action={
            <Button size="small" onClick={() => navigate('settings')}>
              去设置
            </Button>
          }
        />
      ) : templates.isLoading ? (
        <Card loading />
      ) : templates.isError ? (
        <Alert type="error" showIcon message="读不到模板目录" description={errorText(templates.error)} />
      ) : (templates.data?.templates.length ?? 0) === 0 ? (
        <Alert type="info" showIcon message="还没有可以下载的模板" />
      ) : (
        <div className="tpl-list">
          {templates.data?.templates.map((item) => (
            <TemplateCard
              key={item.id}
              id={item.id}
              name={item.name}
              summary={item.summary}
              version={item.version}
              modules={item.modules}
              platform={platform}
              open={selectedId === item.id}
              onOpen={() => setSelectedId(item.id)}
              onClose={() => setSelectedId(null)}
              onDone={(text) => message.success(text)}
              onFail={(text) => message.error(text)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function TemplateCard({
  id,
  name,
  summary,
  version,
  modules,
  platform,
  open,
  onOpen,
  onClose,
  onDone,
  onFail,
}: {
  id: string;
  name: string;
  summary: string;
  version: string;
  modules: string[];
  platform: boolean;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onDone: (text: string) => void;
  onFail: (text: string) => void;
}) {
  const nameOf = useNameOf();
  return (
    <article className="tpl-card" aria-label={name}>
      <div className="tpl-head">
        <div className="tpl-name">{name}</div>
        <Button size="small" aria-label={open ? `收起${name}` : `查看${name}`} onClick={open ? onClose : onOpen}>
          {open ? '收起' : '查看'}
        </Button>
      </div>
      <Typography.Paragraph className="tpl-summary">{summary}</Typography.Paragraph>
      <p className="tpl-meta">
        v{version}
        {modules.length > 0 ? ` · ${modules.map(nameOf).join('、')}` : ''}
      </p>
      {open ? <TemplatePlanView id={id} name={name} platform={platform} onDone={onDone} onFail={onFail} /> : null}
    </article>
  );
}

function TemplatePlanView({
  id,
  name,
  platform,
  onDone,
  onFail,
}: {
  id: string;
  name: string;
  platform: boolean;
  onDone: (text: string) => void;
  onFail: (text: string) => void;
}) {
  const nameOf = useNameOf();
  const snapshot = useProfileSnapshot();
  const detail = useTemplate(id);
  const warehouseOn = snapshot.data?.modules['module.warehouse']?.enabled === true;
  const zoneOn = snapshot.data?.modules['module.zone']?.enabled === true;
  const occupancy = useTemplateOccupancy(Boolean(snapshot.data), warehouseOn, zoneOn);
  const me = usePlatformMe();
  const propose = useProposeProfile();
  const confirm = useConfirmProposal();
  const reject = useRejectProposal();
  const qc = useQueryClient();
  const [pending, setPending] = useState<{ id: string; report: Awaited<ReturnType<typeof propose.mutateAsync>>['report'] } | null>(
    null,
  );
  const [applying, setApplying] = useState(false);
  const pendingRef = useRef<string | null>(null);
  const rejectRef = useRef(reject.mutate);
  rejectRef.current = reject.mutate;

  useEffect(() => {
    return () => {
      const proposalId = pendingRef.current;
      if (proposalId) rejectRef.current(proposalId);
    };
  }, []);

  const dismiss = () => {
    const proposalId = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    if (proposalId) reject.mutate(proposalId);
  };

  if (detail.isLoading || snapshot.isLoading || occupancy.isLoading) {
    return <Card loading style={{ marginTop: 12 }} />;
  }
  if (detail.isError) return <Alert style={{ marginTop: 12 }} type="error" showIcon message={errorText(detail.error)} />;
  if (snapshot.isError || !snapshot.data) {
    return <Alert style={{ marginTop: 12 }} type="error" showIcon message="读不到当前模块配置" />;
  }
  const document = detail.data?.template.document;
  if (!document) return <Alert style={{ marginTop: 12 }} type="error" showIcon message="模板正文是空的" />;

  const occupied = occupancy.isSuccess ? occupancy.data : null;
  const plan = planTemplate({
    document,
    modules: snapshot.data.modules,
    occupied,
    nameOf,
  });
  if (!plan.ok) return <Alert style={{ marginTop: 12 }} type="error" showIcon message={plan.reason} />;

  const label = templateApplyLabel(plan);
  const role = platform ? platformRole(me) : null;
  const identityError = platform && role === 'error';
  const waiting = platform && role === 'loading';
  const gate = !label || waiting || identityError
    ? null
    : platform
      ? templateApplyGate(role, plan.patch.length > 0)
      : localTemplateGate({
          canConfigure: sessionCan('config.propose') && sessionCan('config.confirm'),
          canCreateWarehouse: sessionCan('tool.write:wms.warehouse.create'),
          hasPatch: plan.patch.length > 0,
          hasStructure: plan.structure === 'create',
        });
  const createsWarehouse = plan.structure === 'create';

  const createStructure = async (): Promise<boolean> => {
    let created = false;
    try {
      try {
        await api.createWarehouse({ warehouseCode: plan.warehouseCode, name: plan.warehouseName });
        created = true;
      } catch (error) {
        if (!alreadyThere(error)) throw new Error(`仓库没建成：${errorText(error)}`);
      }
      for (const zone of plan.zones) {
        try {
          await api.createZone({
            zoneCode: zone.zoneCode,
            name: zone.name,
            kind: zone.kind,
            warehouseCode: zone.warehouseCode,
          });
          created = true;
        } catch (error) {
          if (!alreadyThere(error)) {
            throw new Error(`库区 ${zone.zoneCode} 没建成：${errorText(error)}。前面已经建好的会留着。`);
          }
        }
      }
      for (const location of plan.locations) {
        try {
          await api.createLocation({
            locationCode: location.locationCode,
            name: location.name,
            zoneCode: location.zoneCode,
            warehouseCode: location.warehouseCode,
          });
          created = true;
        } catch (error) {
          if (!alreadyThere(error)) {
            throw new Error(`库位 ${location.locationCode} 没建成：${errorText(error)}。前面已经建好的会留着。`);
          }
        }
      }
      return created;
    } finally {
      await qc.invalidateQueries({ queryKey: ['warehouses'] });
      await qc.invalidateQueries({ queryKey: ['zones'] });
      await qc.invalidateQueries({ queryKey: ['locations'] });
      await qc.invalidateQueries({ queryKey: ['template-occupancy'] });
    }
  };

  const apply = async () => {
    if (!label || gate || waiting || identityError) return;
    setApplying(true);
    try {
      if (plan.patch.length > 0) {
        const result = await propose.mutateAsync({ patch: plan.patch, note: `模板市场：应用${name}` });
        pendingRef.current = result.proposalId;
        setPending({ id: result.proposalId, report: result.report });
        return;
      }
      const created = await createStructure();
      onDone(created ? `已按「${name}」建好${plan.warehouseName}` : `「${name}」的仓库、库区和库位已经在了`);
    } catch (error) {
      onFail(errorText(error));
    } finally {
      setApplying(false);
    }
  };

  const applyConfirmed = async () => {
    if (!pending) return;
    setApplying(true);
    try {
      await confirm.mutateAsync({ id: pending.id });
      pendingRef.current = null;
      setPending(null);
      if (createsWarehouse) {
        const created = await createStructure();
        onDone(
          created
            ? `已按「${name}」对齐配置，并建好${plan.warehouseName}`
            : `已按「${name}」对齐配置。仓库、库区和库位已经在了`,
        );
      } else {
        onDone(`已按「${name}」对齐配置`);
      }
    } catch (error) {
      onFail(errorText(error));
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="tpl-plan">
      {plan.missingNames.length > 0 ? (
        <Alert type="warning" showIcon message={`工作区没有${plan.missingNames.join('、')}，不能应用这份模板`} />
      ) : (
        <>
          {plan.openNames.length > 0 ? <div>将打开{plan.openNames.join('、')}。</div> : null}
          {plan.closeNames.length > 0 ? <div>将关掉{plan.closeNames.join('、')}。</div> : null}
          {plan.matchedNames.length > 0 ? <div>已经符合的有{plan.matchedNames.join('、')}。</div> : null}
          {plan.openNames.length === 0 && plan.closeNames.length === 0 && plan.settingLines.length === 0 ? (
            <div>模块和参数已经与这份模板一致。</div>
          ) : null}
          {plan.settingLines.length > 0 ? (
            <ul>
              {plan.settingLines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
          <div>{TEMPLATE_EXACT_LINE}</div>
          <ul>
            {plan.structureLines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {plan.structure === 'clash' ? (
            <>
              <ul>
                {plan.clashLines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <div>{TEMPLATE_CLASH_LINE}</div>
            </>
          ) : null}
          {plan.structure === 'unknown' ? <div>{TEMPLATE_UNKNOWN_LINE}</div> : null}
          {identityError ? <Alert type="warning" showIcon message="读不到平台身份，暂时不能应用" /> : null}
          {gate ? <Alert type="warning" showIcon message={gate} /> : null}
          {label && !gate && !identityError ? (
            <div>
              <Button
                type="primary"
                loading={applying || waiting}
                disabled={applying || waiting || pending !== null}
                onClick={() => void apply()}
              >
                {label}
              </Button>
            </div>
          ) : null}
          {pending ? (
            <ChangeConfirm
              text={templateConfirmText(name, plan, createsWarehouse)}
              report={pending.report}
              confirming={applying}
              onDismiss={dismiss}
              onApply={() => void applyConfirmed()}
              nameOf={nameOf}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

function useNameOf(): (id: string) => string {
  const catalog = useProfileCatalog();
  return (id: string) => catalog.data?.modules.find((item) => item.id === id)?.name ?? presentOf(id).name;
}

function platformRole(
  me: ReturnType<typeof usePlatformMe>,
): string | null | 'loading' | 'error' {
  if (me.isLoading || (me.isFetching && !me.data)) return 'loading';
  if (me.isError) return 'error';
  return me.data?.workspace?.role ?? null;
}

function errorText(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return '没有完成';
}

function alreadyThere(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.code === 'WMS_WAREHOUSE_EXISTS' || error.code === 'WMS_ZONE_EXISTS' || error.code === 'WMS_LOCATION_EXISTS')
  );
}

