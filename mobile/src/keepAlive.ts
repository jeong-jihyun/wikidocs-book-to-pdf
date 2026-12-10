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
      color: '#2563eb',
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
