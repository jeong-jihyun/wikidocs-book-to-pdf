'use client';
// 6단계: 내 구글 드라이브에서 저장할 폴더를 고르는 창
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Api, Folder } from '@/lib/api';
import { Btn, Note } from './ui';

type Crumb = { id: string; name: string };
const ROOT: Crumb = { id: 'root', name: '내 드라이브' };
const SHARED: Crumb = { id: 'shared', name: '공유 문서함' };

export function FolderPicker({ api, session, onClose, onPick }: {
  api: Api; session: string; onClose: () => void; onPick: (f: { id: string; name: string }) => void;
}) {
  const [stack, setStack] = useState<Crumb[]>([ROOT]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const reqNo = useRef(0); // 빨리 눌렀을 때 늦게 도착한 옛 응답을 무시
  const current = stack[stack.length - 1];

  const load = useCallback(async () => {
    const my = ++reqNo.current;
    setLoading(true); setError('');
    try {
      const r = await api.folders(session, current.id);
      if (my === reqNo.current) setFolders(r.folders);
    } catch (e: any) {
      if (my === reqNo.current) { setFolders([]); setError(e?.message ?? '폴더 목록을 가져오지 못했습니다.'); }
    } finally {
      if (my === reqNo.current) setLoading(false);
    }
  }, [api, session, current.id]);

  useEffect(() => { load(); }, [load]);
  const pathText = stack.map((c) => c.name).join(' / ');

  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label="저장할 드라이브 폴더 고르기" onClick={(e) => e.stopPropagation()}>
        <div className="big" style={{ marginBottom: 12 }}>저장할 드라이브 폴더 고르기</div>
        <div className="tabs">
          <button className={`tab ${stack[0].id === 'root' ? 'on' : ''}`} onClick={() => setStack([ROOT])}>내 드라이브</button>
          <button className={`tab ${stack[0].id === 'shared' ? 'on' : ''}`} onClick={() => setStack([SHARED])}>공유 문서함</button>
        </div>
        <div className="note" style={{ marginBottom: 8 }}>지금 위치: {pathText}</div>
        {stack.length > 1 ? <button className="row" onClick={() => setStack(stack.slice(0, -1))}>⬆︎ 위 폴더로</button> : null}
        {loading ? <div style={{ textAlign: 'center', margin: 24 }}><span className="spin" /></div> : null}
        {error ? <div style={{ margin: '12px 0' }}><Note text={error} tone="err" /><Btn title="다시 시도" kind="secondary" onClick={load} /></div> : null}
        {!loading && !error && folders.length === 0 ? (
          <div className="note" style={{ textAlign: 'center', margin: '24px 0' }}>이 위치에는 하위 폴더가 없습니다.{'\n'}아래 버튼으로 여기에 저장할 수 있어요.</div>
        ) : null}
        {folders.map((f) => (
          <button key={f.id} className="row" onClick={() => setStack([...stack, { id: f.id, name: f.name }])}>📁 {f.name}</button>
        ))}
        <Btn
          title={current.id === 'shared' ? '공유 문서함 안의 폴더를 골라 주세요' : '이 폴더에 저장하기'}
          disabled={current.id === 'shared'}
          onClick={() => onPick({ id: current.id, name: pathText })}
        />
        <Btn title="닫기" kind="ghost" onClick={onClose} />
      </div>
    </div>
  );
}
