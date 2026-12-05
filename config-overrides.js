const fs = require('fs-extra');
const webpack = require('webpack');

const OUTPUT_PATH = './build';
const PUBLIC_PATH = './public/';

module.exports = function override(config, env) {
  // Webpack 5 no longer includes Node.js polyfills by default
  // Add fallbacks for packages that need them
  config.resolve.fallback = {
    ...config.resolve.fallback,
    url: require.resolve('url/'),
    util: require.resolve('util/'),
    stream: require.resolve('stream-browserify'),
    buffer: require.resolve('buffer/'),
    path: require.resolve('path-browserify'),
  };

  // Provide Buffer globally for packages that need it
  config.plugins.push(
    new webpack.ProvidePlugin({
      Buffer: ['buffer', 'Buffer'],
      process: 'process/browser',
    })
  );
  if (env === 'development') {
    // Instead of serving built files by server, we write them to
    // disk, because Chrome Extension can only be read from disk
    config = enableWriteToDisk(config);
  }

  if (env === 'production') {
    // Disable code mangling (obfuscation/uglification)
    // because Chrome Web Store do not allow it in review process
    config.optimization.minimize = false;
  }

  // Do the following for production + development:

  // Add background script as separate entry point
  config.entry = {
    index: './src/index.js',
    background: './src/core/backgroundMain.js'
  };

  // Add globalThis polyfill for background scripts; prevents "global is not defined" error
  config.plugins.push(
    new webpack.DefinePlugin({
      'global': 'globalThis'
    })
  );

  // Create cleaner output filenames
  config.output.filename = 'static/js/[name].js';

  // Disable runtime chunk splitting for cleaner files
  config.optimization.runtimeChunk = false;

  // Simplify chunk splitting
  config.optimization.splitChunks = {
    cacheGroups: {
      default: false,
      vendors: false,
      background: {
        name: 'background',
        chunks: 'all',
        test: /backgroundMain/,
        enforce: true
      }
    }
  };

  // Remove service worker plugins if present
  config.plugins = config.plugins.filter(plugin => {
    const pluginName = plugin.constructor.name;
    return pluginName !== 'GenerateSW' &&
           pluginName !== 'InjectManifest' &&
           pluginName !== 'WebpackManifestPlugin';
  });

  return config;
};

function enableWriteToDisk(config) {
  // Configure webpack to write to disk in dev mode
  if (config.devServer) {
    config.devServer.devMiddleware = {
      ...config.devServer.devMiddleware,
      writeToDisk: true,
    };
  }

  // Copying ./public to ./build manually
  copyPublicFolder();

  return config;
}

function copyPublicFolder() {
  fs.removeSync(OUTPUT_PATH);
  fs.copySync(PUBLIC_PATH, OUTPUT_PATH);
}
