import { defineConfig } from 'wxt';

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  // Dev browsers keep a fixed profile, so saved keys and history survive `npm run dev` restarts.
  webExt: {
    firefoxProfile: '.dev-profile/firefox',
    keepProfileChanges: true,
    // Dev add-ons are "temporary": Firefox uninstalls them on exit and would wipe their storage.
    firefoxPref: {
      'extensions.webextensions.keepStorageOnUninstall': true,
      'extensions.webextensions.keepUuidOnUninstall': true,
    },
    chromiumArgs: ['--user-data-dir=./.dev-profile/chrome'],
  },
  manifest: ({ browser }) => ({
    name: 'Fact-Checker',
    description: '__MSG_description__',
    default_locale: 'en',
    // activeTab + scripting: inject into any page only when the user asks (menu or shortcut).
    permissions: ['storage', 'unlimitedStorage', 'contextMenus', 'activeTab', 'scripting'],
    host_permissions: [
      'https://api.openai.com/*',
      'https://api.x.ai/*',
      'https://api.anthropic.com/*',
      'https://generativelanguage.googleapis.com/*',
      'https://api.mistral.ai/*',
      'https://api.perplexity.ai/*',
      'https://openrouter.ai/*',
    ],
    action: { default_title: '__MSG_actionTitle__' },
    commands: {
      'check-video': { suggested_key: { default: 'Alt+Shift+F' }, description: '__MSG_commandCheckVideo__' },
    },
    // The panel is embedded next to videos on any site the user checks.
    web_accessible_resources: [{ resources: ['sidepanel.html'], matches: ['<all_urls>'] }],
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          id: 'fact-checker@lexartlabs.xyz',
          // Captions, video audio, selected text and the page title/URL go to the AI the user picked.
          data_collection_permissions: { required: ['websiteContent', 'browsingActivity'] },
        },
      },
    }),
  }),
});
