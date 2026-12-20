import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.whalesong.rp',
  appName: '鲸歌 RP',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    // 关闭内置 CapacitorHttp 拦截：其默认会缓冲整段响应导致 SSE 无法逐字流式输出。
    // 安卓原生直连与真·流式输出由项目内置的 SseStreamPlugin.java（HttpURLConnection）负责。
    CapacitorHttp: {
      enabled: false,
    },
  },
};

export default config;
