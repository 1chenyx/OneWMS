import { useEffect, useMemo, useRef, useState } from 'react';
import { fieldGet, moduleOn } from '../api.js';
import { OnlineCommandPort } from '../command.js';
import { errorMessage } from '../errors.js';
import { checkLocation, checkSku } from '../receive/model.js';
import { gs1BaseQuantity, lookupLocation, resolveSkuScan } from '../scan/lookup.js';
import { useScanConsole } from '../scan/ScanProvider.js';
import { useFieldSession } from '../session.js';
import {
  countBody,
  nextUncounted,
  openCounts,
  parseCountQty,
  readCountList,
  readCountSheet,
  type CountCard,
  type CountLine,
  type CountSheet,
} from './model.js';

type Phase =
  | { name: 'list'; rows: CountCard[] }
  | { name: 'count'; sheet: CountSheet; step: 'location' | 'sku' | 'qty' };

export function StocktakeWork({ onExit }: { onExit(): void }) {
  const session = useFieldSession();
  const scan = useScanConsole();
  const baseUrl = session.store.connection?.baseUrl ?? '';
  const warehouseOn = moduleOn(session.snapshot, 'module.warehouse');
  const warehouseCode = warehouseOn ? session.store.prefs.warehouseCode : null;
  const port = useMemo(() => new OnlineCommandPort(baseUrl), [baseUrl]);
  const clientId = useRef(crypto.randomUUID()).current;
  const [phase, setPhase] = useState<Phase>({ name: 'list', rows: [] });
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [raw, setRaw] = useState('');
  const phaseRef = useRef(phase);
  const gs1Ref = useRef(false);
  gs1Ref.current = moduleOn(session.snapshot, 'module.gs1');
  phaseRef.current = phase;
  const pendingRef = useRef(false);

  useEffect(() => {
    void loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => scan.subscribe((event) => void onScan(event.raw)), [scan]);

  function setBusy(value: boolean) {
    pendingRef.current = value;
    setPending(value);
  }

  async function loadList() {
    setLoading(true);
    setError(null);
    try {
      const rows = readCountList(await fieldGet(baseUrl, '/api/stocktakes'));
      if (!rows) {
        setError('没读到待盘点');
        return;
      }
      setPhase({ name: 'list', rows: openCounts(rows) });
    } catch (err) {
      setError(errorMessage(err, '没发出去，看完再试'));
    } finally {
      setLoading(false);
    }
  }

  async function openSheet(card: CountCard) {
    setBusy(true);
    setError(null);
    try {
      const sheet = readCountSheet(await fieldGet(baseUrl, `/api/stocktakes/${encodeURIComponent(card.stocktakeNo)}`));
      if (!sheet || sheet.state !== 'created') {
        setError('电脑上已经改过这张单');
        return;
      }
      setPhase({ name: 'count', sheet, step: 'location' });
      setRaw('');
    } catch (err) {
      setError(errorMessage(err, '没发出去，看完再试'));
    } finally {
      setBusy(false);
    }
  }

  async function submitQty(sheet: CountSheet, line: CountLine, text: string) {
    const parsed = parseCountQty(text);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    await port.submit({
      clientId,
      method: 'POST',
      path: `/api/stocktakes/${encodeURIComponent(sheet.stocktakeNo)}/count`,
      body: countBody(line, parsed.qty),
    });
    const next = readCountSheet(await fieldGet(baseUrl, `/api/stocktakes/${encodeURIComponent(sheet.stocktakeNo)}`));
    if (!next) {
      setError('没读到盘点明细');
      return;
    }
    setPhase({ name: 'count', sheet: next, step: 'location' });
    setRaw('');
  }

  async function accept(text: string) {
    const current = phaseRef.current;
    if (current.name !== 'count' || pendingRef.current) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    const line = nextUncounted(current.sheet.lines);
    if (!line) return;
    setBusy(true);
    setError(null);
    try {
      if (current.step === 'location') {
        const hit = await lookupLocation(baseUrl, trimmed);
        const message = checkLocation(hit, line.locationCode, warehouseCode);
        if (message) {
          setError(message);
          return;
        }
        setPhase({ ...current, step: 'sku' });
        setRaw('');
        return;
      }
      if (current.step === 'sku') {
        const resolved = await resolveSkuScan(baseUrl, trimmed, gs1Ref.current);
        if (resolved.message) {
          setError(resolved.message);
          return;
        }
        const message = checkSku(resolved.hit, line.skuCode);
        if (message) {
          setError(message === '不是这张单上的' ? '不是这行要盘的' : message);
          return;
        }
        const parsed = resolved.parsed;
        if (parsed?.kind === 'gs1' && parsed.batchNo && parsed.batchNo !== line.batchNo) {
          setError('批次不对');
          return;
        }
        const qty = parsed?.kind === 'gs1' ? gs1BaseQuantity(parsed) : null;
        setPhase({ ...current, step: 'qty' });
        setRaw(qty == null ? '' : String(qty));
        return;
      }
      await submitQty(current.sheet, line, trimmed);
    } catch (err) {
      setError(errorMessage(err, '没发出去，看完再试'));
    } finally {
      setBusy(false);
    }
  }

  async function onScan(text: string) {
    const current = phaseRef.current;
    if (current.name === 'count' && current.step === 'qty') return;
    setRaw(text);
    await accept(text);
  }

  if (phase.name === 'list') {
    return (
      <>
        <h1 className="field-title">待盘点</h1>
        {error ? <p className="field-error" role="alert">{error}</p> : null}
        {loading ? <p className="field-empty">正在读取</p> : null}
        {!loading && phase.rows.length === 0 ? <p className="field-empty">没有待盘</p> : null}
        {phase.rows.map((card) => (
          <button key={card.stocktakeNo} type="button" className="field-choice" onClick={() => void openSheet(card)}>
            <span className="field-mono">{card.stocktakeNo}</span>
            <span className="field-meta">
              {card.countedCount}/{card.lineCount} 已录
            </span>
          </button>
        ))}
        <p className="field-hint">手机只记实盘。回到电脑关单。</p>
        <button type="button" className="field-secondary" onClick={onExit}>
          返回
        </button>
      </>
    );
  }

  const line = nextUncounted(phase.sheet.lines);
  const scope = phase.sheet.scope === '全场' ? '全场' : phase.sheet.scope.join('、');
  return (
    <>
      <h1 className="field-title">盘点</h1>
      <p className="field-mono">{phase.sheet.stocktakeNo}</p>
      <p className="field-meta">{scope}</p>
      {error ? <p className="field-error" role="alert">{error}</p> : null}
      {!line ? (
        <p className="field-hint">实盘都记下了。回到电脑关单才会改库存。</p>
      ) : (
        <>
          <p className="field-kicker">{phase.step === 'location' ? '扫库位' : phase.step === 'sku' ? '扫货品' : '填实盘数量'}</p>
          <p className="field-mono">{line.locationCode}</p>
          <p>
            {line.skuCode} {line.name}
            {line.batchNo !== 'DEFAULT' ? ` · ${line.batchNo}` : ''}
          </p>
          <p className="field-hint">账面 {line.expectedQty}{line.unit ? ` ${line.unit}` : ''}。录入不改库存。</p>
          <input
            className="field-input"
            value={raw}
            inputMode={phase.step === 'qty' ? 'decimal' : 'text'}
            aria-label={phase.step === 'location' ? '库位' : phase.step === 'sku' ? '货品' : '实盘数量'}
            onChange={(event) => setRaw(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void accept(raw);
            }}
          />
          <button type="button" className="field-primary" disabled={pending} onClick={() => void accept(raw)}>
            确认
          </button>
        </>
      )}
      <p className="field-hint">回到电脑关单。</p>
      <button type="button" className="field-secondary" onClick={() => void loadList()}>
        返回
      </button>
    </>
  );
}
