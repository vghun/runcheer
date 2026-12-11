const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

const config = getDefaultConfig(__dirname);

// The generated native projects (ios/Pods is over 1 GB) hold no JavaScript for the app: do not crawl them.
const native = [path.join(__dirname, 'ios'), path.join(__dirname, 'android')].map((d) => new RegExp(`^${d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/.*`));
const existing = config.resolver.blockList;
config.resolver.blockList = [...(Array.isArray(existing) ? existing : existing ? [existing] : []), ...native];

module.exports = config;
