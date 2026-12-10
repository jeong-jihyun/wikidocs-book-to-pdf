// 진행 중인 작업이 있으면 어느 탭에 있든(앱이 가려져도) 2초마다 상태를 읽어 상단 알림에 진행률을 보여 줍니다.
// 끝나면 "완성"/"멈춤" 알림으로 바꾸고, 앱을 다시 열면 알림을 지웁니다.
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { Api } from './api';
import { showFinal, showProgress, stopKeepAlive } from './keepAlive';
import { overall } from './screens/ProgressScreen';

const ACTIVE = ['collecting', 'queued', 'running'];

export function useJobNotifier(api: Api, jobId: string) {
  const final = useRef(false);

  useEffect(() => {
    if (!jobId) return;
    let alive = true;
    let busy = false;
    let saw = false; // 진행 중인 모습을 한 번이라도 봤을 때만 완료 알림을 띄움
    let t: ReturnType<typeof setInterval> | null = null;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        const j = await api.getJob(jobId);
        if (!alive) return;
        if (ACTIVE.includes(j.status)) {
          saw = true;
          final.current = false;
          const pct = Math.round(overall(j) * 100);
          const count = j.total ? ` · ${j.done}/${j.total}` : '';
          await showProgress(j.phase_label || '위키독스 PDF', `${pct}%${count}  ${j.book_title || ''}`.trim(), pct);
          return;
        }
        if (t) clearInterval(t);
        if (!saw) return;
        final.current = true;
        if (j.status === 'done') await showFinal('PDF가 완성되었습니다', `${j.book_title || j.output_name} — 눌러서 앱 열기`);
        else if (j.status === 'error') await showFinal('변환이 멈췄습니다', j.message || '앱에서 이유를 확인해 주세요');
        else await stopKeepAlive();
      } catch (e: any) {
        if (e?.status === 404 && t) clearInterval(t); // 서버가 작업을 잊음
      } finally {
        busy = false;
      }
    };
    void tick();
    t = setInterval(tick, 2000);
    return () => {
      alive = false;
      if (t) clearInterval(t);
    };
  }, [api, jobId]);

  // 끝난 알림은 사용자가 앱으로 돌아오면 지움
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active' && final.current) {
        final.current = false;
        setTimeout(() => void stopKeepAlive(), 3000);
      }
    });
    return () => sub.remove();
  }, []);
}
