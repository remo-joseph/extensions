const path = require('path');
const webpack = require('webpack');
const CopyPlugin = require('copy-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');

// Read config for injection
const fs = require('fs');
let configContent;
try {
  configContent = fs.readFileSync('./config.js', 'utf8');
} catch (e) {
  console.error('\n❌ ERROR: config.js not found!\n');
  console.error('To fix this, copy the example config file:');
  console.error('  cp config.example.js config.js\n');
  console.error('Then edit config.js with your settings if needed.\n');
  process.exit(1);
}

module.exports = {
  entry: {
    popup: ['./config.js', './src/popup/index.js'],
    background: ['./config.js', './src/background/index.js'],
    content: './src/content/youtube.js',
    'chatgpt-content': './src/content/chatgpt.js',
    'google-workspace-content': './src/content/google-workspace.js',
    'pdf-content': './src/content/pdf.js',
    'edpuzzle-content': './src/content/edpuzzle.js'
  },
  output: {
    path: path.resolve(__dirname, 'dist'),
    filename: '[name].js',
    clean: true
  },
  module: {
    rules: [
      {
        test: /\.css$/,
        use: [MiniCssExtractPlugin.loader, 'css-loader']
      }
    ]
  },
  plugins: [
    new MiniCssExtractPlugin({
      filename: '[name].css'
    }),
    new CopyPlugin({
      patterns: [
        { 
          from: 'manifest.json',
          transform(content) {
            const manifest = JSON.parse(content.toString());
            // Update paths for bundled files
            manifest.background.service_worker = 'background.js';
            // Don't use default_popup - we'll open as a tab for persistence
            delete manifest.action.default_popup;
            manifest.content_scripts = [
              {
                matches: ['https://www.youtube.com/*', 'https://youtube.com/*'],
                js: ['content.js'],
                run_at: 'document_idle'
              },
              {
                matches: ['https://chat.openai.com/*', 'https://chatgpt.com/*'],
                js: ['chatgpt-content.js'],
                run_at: 'document_idle'
              },
              {
                matches: [
                  'https://docs.google.com/document/*',
                  'https://docs.google.com/presentation/*',
                  'https://docs.google.com/forms/*',
                  'https://forms.google.com/*'
                ],
                js: ['google-workspace-content.js'],
                run_at: 'document_idle'
              },
              {
                matches: ['https://edpuzzle.com/*', 'https://*.edpuzzle.com/*'],
                js: ['edpuzzle-content.js'],
                run_at: 'document_idle'
              }
              // PDF content script is registered dynamically via chrome.scripting.registerContentScripts
              // after the user grants optional PDF host permissions (avoids "Broad Host Permissions" CWS flag)
            ];
            return JSON.stringify(manifest, null, 2);
          }
        },
        { from: 'popup.html', to: 'popup.html' },
        { from: 'welcome.html', to: 'welcome.html' },
        { from: 'welcome.js', to: 'welcome.js' },
        { from: 'Readability.js', to: 'Readability.js' },
        { from: 'config.js', to: 'config.js' },
        { from: '*.png', to: '[name][ext]' },
        { from: '*.jpg', to: '[name][ext]' },
        { from: '*.svg', to: '[name][ext]' },
        { from: '*.json', to: '[name][ext]', globOptions: { ignore: ['**/package*.json'] } }
      ]
    })
  ],
  resolve: {
    extensions: ['.js']
  },
  optimization: {
    minimize: false // Keep readable for debugging
  },
  devtool: 'source-map'
};

