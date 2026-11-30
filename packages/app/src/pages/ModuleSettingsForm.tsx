import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { App as AntApp, Button, Form, Input, InputNumber, Modal, Select, Switch, Typography } from 'antd';
import type { ParameterProperty, ParameterSchema } from '@one/core';

/**
 * 声明式模块的 settings.schema。
 * string / number / integer / boolean 可改。array 与 object 只说明，不进补丁。
 * minimum / maximum / enum / 整数只约束这张表单，服务端今天不按 schema 拒绝模块设置。
 */

const BLOCKED = '这种设置要用专用页面，这里不能改。';

const EDITABLE = new Set<ParameterProperty['type']>(['string', 'number', 'integer', 'boolean']);

export interface SettingsPatchOp {
  op: 'replace';
  path: string;
  value: unknown;
}

/** 有 schema 且至少有一个能画的属性时才返回 schema，否则不显示「参数」。 */
export function settingsSchemaFor(
  manifest: { settings?: { schema?: ParameterSchema } } | null | undefined,
): ParameterSchema | null {
  const schema = manifest?.settings?.schema;
  if (!schema?.properties) return null;
  const renderable = Object.values(schema.properties).some((prop) => EDITABLE.has(prop.type));
  return renderable ? schema : null;
}

export default function ModuleSettingsForm({
  open,
  moduleId,
  moduleName,
  schema,
  settings,
  saving,
  onClose,
  onSubmit,
}: {
  open: boolean;
  moduleId: string;
  moduleName: string;
  schema: ParameterSchema;
  settings: Record<string, unknown> | undefined;
  saving: boolean;
  onClose: () => void;
  onSubmit: (patch: SettingsPatchOp[]) => void;
}) {
  return (
    <Modal
      title={`${moduleName}的参数`}
      open={open}
      onCancel={onClose}
      footer={null}
      width={480}
      destroyOnHidden
      maskClosable={false}
    >
      {open ? (
        <SettingsFields
          moduleId={moduleId}
          schema={schema}
          settings={settings ?? {}}
          saving={saving}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      ) : null}
    </Modal>
  );
}

function SettingsFields({
  moduleId,
  schema,
  settings,
  saving,
  onClose,
  onSubmit,
}: {
  moduleId: string;
  schema: ParameterSchema;
  settings: Record<string, unknown>;
  saving: boolean;
  onClose: () => void;
  onSubmit: (patch: SettingsPatchOp[]) => void;
}) {
  const { message } = AntApp.useApp();
  const [form] = Form.useForm<Record<string, unknown>>();
  const [initial] = useState(() => initialSettings(schema, settings));
  const fields = Object.entries(schema.properties ?? {});

  const save = (draft: Record<string, unknown>) => {
    const dropped = droppedFields(schema, initial, draft);
    if (dropped.length > 0) {
      form.setFields(dropped.map((item) => ({ name: item.key, errors: [item.message] })));
    }
    const patch = buildSettingsPatch(moduleId, schema, initial, draft);
    if (patch.length === 0) {
      message.warning(dropped.length > 0 ? '有的值超出这张表单的限制，没有提交' : '没有要改的参数');
      return;
    }
    if (dropped.length > 0) {
      message.warning('有的值超出这张表单的限制，没有放进这次修改');
    }
    onSubmit(patch);
  };

  return (
    <Form form={form} layout="vertical" requiredMark={false} initialValues={initial} onFinish={save}>
      {fields.map(([key, prop]) => {
        const label = labelOf(prop, key);
        const editable = EDITABLE.has(prop.type);
        return (
          <Form.Item
            key={key}
            label={label}
            name={editable ? key : undefined}
            valuePropName={prop.type === 'boolean' ? 'checked' : 'value'}
            extra={constraintHint(prop)}
          >
            {fieldControl(prop, label)}
          </Form.Item>
        );
      })}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <Button onClick={onClose} disabled={saving}>
          取消
        </Button>
        <Button type="primary" htmlType="submit" loading={saving}>
          保存
        </Button>
      </div>
    </Form>
  );
}

/** type → 控件。array / object 没有输入。 */
function fieldControl(prop: ParameterProperty, label: string) {
  if (prop.type === 'string' && prop.enum && prop.enum.length > 0) {
    return (
      <Select
        aria-label={label}
        style={{ width: '100%' }}
        placeholder="请选择"
        options={prop.enum.map((item) => ({ value: item, label: String(item) }))}
      />
    );
  }
  switch (prop.type) {
    case 'string':
      return <Input aria-label={label} />;
    case 'number':
      return <InputNumber aria-label={label} style={{ width: '100%' }} />;
    case 'integer':
      return (
        <InputNumber
          aria-label={label}
          style={{ width: '100%' }}
          step={1}
          parser={integerParser}
          onKeyDown={rejectDecimalKey}
        />
      );
    case 'boolean':
      return <Switch aria-label={label} />;
    default:
      return <Typography.Text type="secondary">{BLOCKED}</Typography.Text>;
  }
}

function labelOf(prop: ParameterProperty, key: string): string {
  const text = prop.description?.trim();
  return text ? text : key;
}

function constraintHint(prop: ParameterProperty): string | undefined {
  if (prop.type !== 'number' && prop.type !== 'integer') return undefined;
  const parts: string[] = [];
  if (prop.type === 'integer') parts.push('整数');
  if (prop.minimum !== undefined && prop.maximum !== undefined) parts.push(`${prop.minimum} 到 ${prop.maximum}`);
  else if (prop.minimum !== undefined) parts.push(`不小于 ${prop.minimum}`);
  else if (prop.maximum !== undefined) parts.push(`不大于 ${prop.maximum}`);
  return parts.length > 0 ? parts.join('，') : undefined;
}

function rejectDecimalKey(event: KeyboardEvent<HTMLInputElement>): void {
  if (event.key === '.' || event.key === ',' || event.key === 'e' || event.key === 'E' || event.key === '+') {
    event.preventDefault();
  }
}

/** 含小数点或非整数的输入不当成值，失焦后回到上一个整数。 */
function integerParser(display: string | undefined): string {
  const text = (display ?? '').trim();
  if (text === '' || text === '-') return text;
  return /^-?\d+$/.test(text) ? text : 'NaN';
}

function initialSettings(schema: ParameterSchema, settings: Record<string, unknown>): Record<string, unknown> {
  const initial: Record<string, unknown> = {};
  for (const [key, prop] of Object.entries(schema.properties ?? {})) {
    if (!EDITABLE.has(prop.type)) continue;
    initial[key] = initialValue(prop, settings[key]);
  }
  return initial;
}

function initialValue(prop: ParameterProperty, current: unknown): unknown {
  if (typeOk(prop, current)) return current;
  if (prop.default !== undefined && typeOk(prop, prop.default)) return prop.default;
  if (prop.type === 'boolean') return false;
  if (prop.type === 'string') return prop.enum?.length ? undefined : '';
  return null;
}

function typeOk(prop: ParameterProperty, value: unknown): boolean {
  if (prop.type === 'string') return typeof value === 'string';
  if (prop.type === 'boolean') return typeof value === 'boolean';
  if (prop.type === 'number' || prop.type === 'integer') return typeof value === 'number' && Number.isFinite(value);
  return false;
}

function buildSettingsPatch(
  moduleId: string,
  schema: ParameterSchema,
  initial: Record<string, unknown>,
  draft: Record<string, unknown>,
): SettingsPatchOp[] {
  const patch: SettingsPatchOp[] = [];
  for (const [key, prop] of Object.entries(schema.properties ?? {})) {
    if (!EDITABLE.has(prop.type)) continue;
    const value = normalize(prop, draft[key]);
    if (Object.is(initial[key], value)) continue;
    if (!accepted(prop, value)) continue;
    patch.push({ op: 'replace', path: `/modules/${moduleId}/settings/${key}`, value });
  }
  return patch;
}

function droppedFields(
  schema: ParameterSchema,
  initial: Record<string, unknown>,
  draft: Record<string, unknown>,
): { key: string; message: string }[] {
  const dropped: { key: string; message: string }[] = [];
  for (const [key, prop] of Object.entries(schema.properties ?? {})) {
    if (!EDITABLE.has(prop.type)) continue;
    const value = normalize(prop, draft[key]);
    if (Object.is(initial[key], value) || accepted(prop, value)) continue;
    dropped.push({ key, message: rejectMessage(prop, value) });
  }
  return dropped;
}

function normalize(prop: ParameterProperty, value: unknown): unknown {
  if ((prop.type === 'number' || prop.type === 'integer') && typeof value === 'string') {
    const text = value.trim();
    if (text === '') return null;
    const parsed = Number(text);
    return Number.isFinite(parsed) ? parsed : value;
  }
  return value;
}

function accepted(prop: ParameterProperty, value: unknown): boolean {
  switch (prop.type) {
    case 'string':
      return typeof value === 'string' && enumOk(prop, value);
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) && inRange(prop, value) && enumOk(prop, value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value) && inRange(prop, value) && enumOk(prop, value);
    case 'boolean':
      return typeof value === 'boolean';
    default:
      return false;
  }
}

function enumOk(prop: ParameterProperty, value: unknown): boolean {
  if (!prop.enum) return true;
  return prop.enum.some((item) => item === value);
}

function inRange(prop: ParameterProperty, value: number): boolean {
  if (prop.minimum !== undefined && value < prop.minimum) return false;
  if (prop.maximum !== undefined && value > prop.maximum) return false;
  return true;
}

function rejectMessage(prop: ParameterProperty, value: unknown): string {
  if (prop.type === 'integer' && typeof value === 'number' && !Number.isInteger(value)) return '必须是整数';
  if ((prop.type === 'number' || prop.type === 'integer') && typeof value === 'number') {
    if (prop.minimum !== undefined && value < prop.minimum) return `不能小于 ${prop.minimum}`;
    if (prop.maximum !== undefined && value > prop.maximum) return `不能大于 ${prop.maximum}`;
  }
  if (value === null || value === undefined || value === '') return '留空不会写入';
  return '不在这张表单能改的取值里';
}
