import { defineConfig } from 'wxt';

// See https://wxt.dev/api/config.html
export default defineConfig({
  modules: ['@wxt-dev/module-vue'],
  manifest: {
    action: {
      default_title: 'Open Media Bee',
    },
    permissions: ['tabs'],
    host_permissions: ['<all_urls>'],
  },
});
