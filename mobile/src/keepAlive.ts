import { PermissionsAndroid, Platform } from 'react-native';
import BackgroundService from 'react-native-background-actions';

// 위키독스에서 받는 동안 안드로이드가 앱을 재우지 못하게 "받는 중" 알림(포그라운드 서비스)을 띄웁니다.
// 작업 함수는 서비스를 살려 두기만 하고, 실제 받기는 기존 relay 코드가 그대로 합니다.
const idle = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function keepAliveTask() {
  while (BackgroundService.isRunning()) {
    await idle(2000);
  }
}

export async function startKeepAlive(title: string, desc: string): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    // 안드로이드 13+ 는 알림을 보이려면 허용이 필요합니다. 거절해도 서비스는 돕니다.
    if (Platform.Version >= 33) {
      await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS' as never);
    }
    if (BackgroundService.isRunning()) {
      await BackgroundService.updateNotification({ taskTitle: title, taskDesc: desc });
      return;
    }
    await BackgroundService.start(keepAliveTask, {
      taskName: 'wikidocs-relay',
      taskTitle: title,
      taskDesc: desc,
      taskIcon: { name: 'ic_launcher', type: 'mipmap' },
      color: '#1c64f2',
      linkingURI: 'wikidocs2pdf://',
      foregroundServiceType: ['dataSync'],
    });
  } catch {
    // 알림 권한이 없거나 서비스 시작이 막혀도 받기 자체는 계속 시도합니다.
  }
}

export async function stopKeepAlive(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    if (BackgroundService.isRunning()) await BackgroundService.stop();
  } catch {
    /* 무시 */
  }
}

// ── 진행 상황 알림: 단계·진행 막대를 상단 알림에 실시간 표시
let lastKey = '';
export async function showProgress(title: string, desc: string, pct: number): Promise<void> {
  if (Platform.OS !== 'android') return;
  const key = `${title}|${desc}|${pct}`;
  if (key === lastKey && BackgroundService.isRunning()) return;
  lastKey = key;
  try {
    if (!BackgroundService.isRunning()) await startKeepAlive(title, desc);
    await BackgroundService.updateNotification({
      taskTitle: title,
      taskDesc: desc,
      progressBar: { max: 100, value: Math.max(0, Math.min(100, pct)), indeterminate: false },
    });
  } catch {
    /* 알림 실패는 무시 */
  }
}

// 끝났을 때: 막대 없이 결과 문구만 (앱을 다시 열면 알림을 지움)
export async function showFinal(title: string, desc: string): Promise<void> {
  if (Platform.OS !== 'android') return;
  lastKey = '';
  try {
    if (!BackgroundService.isRunning()) await startKeepAlive(title, desc);
    await BackgroundService.updateNotification({ taskTitle: title, taskDesc: desc });
  } catch {
    /* 무시 */
  }
}
