// react-native-background-actions 의 서비스에 안드로이드 14+ 가 요구하는 "서비스 종류(dataSync)"와 권한을 붙입니다.
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withForegroundService(config) {
  return withAndroidManifest(config, (cfg) => {
    const m = cfg.modResults.manifest;
    m.$['xmlns:tools'] = 'http://schemas.android.com/tools';

    m['uses-permission'] = m['uses-permission'] || [];
    for (const name of [
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
      'android.permission.WAKE_LOCK',
      'android.permission.POST_NOTIFICATIONS',
    ]) {
      if (!m['uses-permission'].some((p) => p.$['android:name'] === name)) {
        m['uses-permission'].push({ $: { 'android:name': name } });
      }
    }

    const app = m.application[0];
    app.service = app.service || [];
    const svc = 'com.asterinet.react.bgactions.RNBackgroundActionsTask';
    let node = app.service.find((s) => s.$['android:name'] === svc);
    if (!node) {
      node = { $: { 'android:name': svc } };
      app.service.push(node);
    }
    node.$['android:foregroundServiceType'] = 'dataSync';
    node.$['android:exported'] = 'false';
    node.$['tools:node'] = 'merge';
    return cfg;
  });
};
