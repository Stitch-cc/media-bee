export type TestLinkType = 'hls-clear' | 'hls-encrypted' | 'dash-clear' | 'dash-drm';

export type TestLinkItem = {
  id: string;
  name: string;
  url: string;
  type: TestLinkType;
  drm: 'none' | 'aes' | 'widevine-playready-fairplay' | 'unknown';
  needsLicense: boolean;
  note: string;
};

export const TEST_LINK_CATALOG: TestLinkItem[] = [
  {
    id: 'hls-clear-mux-x36xhzz',
    name: 'Mux x36xhzz (HLS 明文 ABR)',
    url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    type: 'hls-clear',
    drm: 'none',
    needsLicense: false,
    note: '用于基础解析与多分辨率选择回归，默认推荐。',
  },
  {
    id: 'hls-clear-mux-720',
    name: 'Mux 720p 子清单 (HLS 明文单码率)',
    url: 'https://test-streams.mux.dev/x36xhzz/url_0/193039199_mp4_h264_aac_hd_7.m3u8',
    type: 'hls-clear',
    drm: 'none',
    needsLicense: false,
    note: '用于单分辨率与分片任务生成验证。',
  },
  {
    id: 'hls-sample-aes-bbb',
    name: 'Mux BBB SAMPLE-AES (HLS 加密)',
    url: 'https://test-streams.mux.dev/bbbAES/playlists/sample_aes/index.m3u8',
    type: 'hls-encrypted',
    drm: 'aes',
    needsLicense: false,
    note: '用于 HLS 加密标签与 key 信息路径验证。',
  },
  {
    id: 'hls-aes-rmp',
    name: 'Radiant BBB AES-128 (HLS 加密)',
    url: 'https://www.radiantmediaplayer.com/media/rmp-segment/bbb-abr-aes/playlist.m3u8',
    type: 'hls-encrypted',
    drm: 'aes',
    needsLicense: false,
    note: '用于 AES-128 兼容性验证。',
  },
  {
    id: 'dash-clear-bbb',
    name: 'DASH BBB (明文)',
    url: 'https://dash.akamaized.net/akamai/bbb_30fps/bbb_30fps.mpd',
    type: 'dash-clear',
    drm: 'none',
    needsLicense: false,
    note: '用于 MPD 明文结构与轨道提取验证。',
  },
  {
    id: 'dash-drm-axinom-single',
    name: 'Axinom DRM DASH Single Key',
    url: 'https://media.axprod.net/TestVectors/Dash/protected_dash_1080p_h264_singlekey/manifest.mpd',
    type: 'dash-drm',
    drm: 'widevine-playready-fairplay',
    needsLicense: true,
    note: '可用于解析与加密信息识别；完整解密测试需要许可证参数。',
  },
  {
    id: 'hls-drm-axinom-single',
    name: 'Axinom DRM HLS Single Key',
    url: 'https://media.axprod.net/TestVectors/Hls/protected_hls_1080p_h264_singlekey/manifest.m3u8',
    type: 'hls-encrypted',
    drm: 'widevine-playready-fairplay',
    needsLicense: true,
    note: '可用于解析与密钥占位验证；完整解密链路需 license token。',
  },
];
