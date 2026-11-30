import { useEffect, useMemo, useRef, useState } from 'react';
import { fieldGet, moduleOn } from '../api.js';
import { OnlineCommandPort } from '../command.js';
import { errorMessage } from '../errors.js';
import { checkLocation, checkSku } from '../receive/model.js';
import { lookupLocation, resolveSkuScan } from '../scan/lookup.js';
import { useScanConsole } from '../scan/ScanProvider.js';
import { useFieldSession } from '../session.js';
import { allDone, nextOpenLine, pickBody, readPick, readPickList, type PickDoc, type PickLine } from './model.js';

type Phase =
  | { name: 'list'; rows: PickDoc[] }
  | { name: 'work'; doc: PickDoc; step: 'location' | 'sku' }
  | { name: 'ready'; doc: PickDoc }
  | { name: 'done'; pickingNo: string };

export function PickWork({ onExit }: { onExit(): void }) {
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
    // 只在进入拣货时拉一次。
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
      const rows = readPickList(await fieldGet(baseUrl, '/api/pickings?state=created'));
      if (!rows) {
        setError('没读到待拣货');
        return;
      }
      setPhase({ name: 'list', rows });
    } catch (err) {
      setError(errorMessage(err, '没发出去，看完再试'));
    } finally {
      setLoading(false);
    }
  }

  function openDoc(doc: PickDoc) {
    if (allDone(doc.lines)) setPhase({ name: 'ready', doc });
    else setPhase({ name: 'work', doc, step: 'location' });
    setRaw('');
    setError(null);
  }

  async function reload(pickingNo: string) {
    const doc = readPick(await fieldGet(baseUrl, `/api/pickings/${encodeURIComponent(pickingNo)}`));
    if (!doc || doc.state !== 'created') {
      setError('电脑上已经改过这张单');
      return null;
    }
    return doc;
  }

  async function submitLine(doc: PickDoc, line: PickLine) {
    await port.submit({
      clientId,
      method: 'POST',
      path: `/api/pickings/${encodeURIComponent(doc.pickingNo)}/pick`,
      body: pickBody(line),
    });
    const next = await reload(doc.pickingNo);
    if (!next) return;
    openDoc(next);
  }

  async function accept(text: string) {
    const current = phaseRef.current;
    if (current.name !== 'work' || pendingRef.current) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    const line = nextOpenLine(current.doc.lines);
    if (!line) {
      setPhase({ name: 'ready', doc: current.doc });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (current.step === 'location') {
        const hit = await lookupLocation(baseUrl, trimmed);
        const message = checkLocation(hit, line.suggestedLocationCode, warehouseCode);
        if (message) {
          setError(message);
          return;
        }
        setPhase({ ...current, step: 'sku' });
        setRaw('');
        return;
      }
      const resolved = await resolveSkuScan(baseUrl, trimmed, gs1Ref.current);
      if (resolved.message) {
        setError(resolved.message);
        return;
      }
      const message = checkSku(resolved.hit, line.skuCode);
      if (message) {
        setError(message === '不是这张单上的' ? '不是这行要拣的' : message);
        return;
      }
      await submitLine(current.doc, line);
    } catch (err) {
      setError(errorMessage(err, '没发出去，看完再试'));
    } finally {
      setBusy(false);
    }
  }

  async function onScan(text: string) {
    setRaw(text);
    await accept(text);
  }

  async function closePick(doc: PickDoc) {
    setBusy(true);
    setError(null);
    try {
      await port.submit({
        clientId,
        method: 'POST',
        path: `/api/pickings/${encodeURIComponent(doc.pickingNo)}/close`,
        body: {},
      });
      setPhase({ name: 'done', pickingNo: doc.pickingNo });
    } catch (err) {
      setError(errorMessage(err, '没发出去，看完再试'));
    } finally {
      setBusy(false);
    }
  }

  if (phase.name === 'done') {
    return (
      <>
        <h1 className="field-title">拣货完成</h1>
        <p className="field-mono">{phase.pickingNo}</p>
        <p className="field-hint">这张拣货单已关。出库单到电脑上继续发货。</p>
        <button type="button" className="field-primary" onClick={onExit}>
          返回
        </button>
      </>
    );
  }

  if (phase.name === 'list') {
    return (
      <>
        <h1 className="field-title">待拣货</h1>
        {error ? <p className="field-error" role="alert">{error}</p> : null}
        {loading ? <p className="field-empty">正在读取</p> : null}
        {!loading && phase.rows.length === 0 ? <p className="field-empty">没有待拣</p> : null}
        {phase.rows.map((doc) => (
          <button key={doc.pickingNo} type="button" className="field-choice" onClick={() => openDoc(doc)}>
            <span className="field-mono">{doc.pickingNo}</span>
            <span className="field-meta">{doc.lines.length} 行</span>
          </button>
        ))}
        <button type="button" className="field-secondary" onClick={onExit}>
          返回
        </button>
      </>
    );
  }

  const doc = phase.doc;
  const line = phase.name === 'work' ? nextOpenLine(doc.lines) : null;
  return (
    <>
      <h1 className="field-title">拣货</h1>
      <p className="field-mono">{doc.pickingNo}</p>
      {error ? <p className="field-error" role="alert">{error}</p> : null}
      {phase.name === 'ready' || !line ? (
        <>
          <p className="field-hint">行都拣满了。关单后库存才扣。</p>
          <button type="button" className="field-primary" disabled={pending} onClick={() => void closePick(doc)}>
            完成拣货
          </button>
        </>
      ) : (
        <>
          <p className="field-kicker">{phase.step === 'location' ? '扫库位' : '扫货品'}</p>
          <p className="field-mono">{line.suggestedLocationCode}</p>
          <p>
            {line.skuCode} {line.skuName} · {line.qtyToPick}
            {line.unit ? ` ${line.unit}` : ''}
          </p>
          <p className="field-hint">按建议库位和货品拣满。这一步不改数量。</p>
          <input
            className="field-input"
            value={raw}
            aria-label={phase.step === 'location' ? '库位' : '货品'}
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
      <button type="button" className="field-secondary" onClick={() => void loadList()}>
        返回
      </button>
    </>
  );
}
