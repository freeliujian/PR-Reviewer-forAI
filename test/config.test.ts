/**
 * config.ts 测试用例
 * 测试配置加载、默认值、环境变量覆盖
 */

import type { AppConfig } from '../src/reviewer/types';

// 存储原始环境变量
let originalEnv: NodeJS.ProcessEnv;

beforeEach(() => {
  // 保存原始环境变量
  originalEnv = { ...process.env };
});

afterEach(() => {
  // 恢复原始环境变量
  process.env = originalEnv;
  // 清除模块缓存以重新加载配置
  jest.resetModules();
});

describe('config', () => {
  describe('moonshot 配置', () => {
    test('应使用默认值当环境变量未设置', () => {
      delete process.env.MOONSHOT_API_KEY;
      delete process.env.MOONSHOT_BASE_URL;
      delete process.env.MOONSHOT_MODEL;
      delete process.env.MOONSHOT_TEMPERATURE;

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const config: AppConfig = require('../src/reviewer/config').config;

      expect(config.moonshot.apiKey).toBeUndefined();
      expect(config.moonshot.baseURL).toBe('https://api.moonshot.cn/v1');
      expect(config.moonshot.model).toBe('moonshot-v1-8k');
      expect(config.moonshot.temperature).toBe(0.3);
    });

    test('应使用环境变量覆盖默认值', () => {
      process.env.MOONSHOT_API_KEY = 'test-api-key';
      process.env.MOONSHOT_BASE_URL = 'https://custom.api.com/v1';
      process.env.MOONSHOT_MODEL = 'moonshot-v1-32k';
      process.env.MOONSHOT_TEMPERATURE = '0.5';

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const config: AppConfig = require('../src/reviewer/config').config;

      expect(config.moonshot.apiKey).toBe('test-api-key');
      expect(config.moonshot.baseURL).toBe('https://custom.api.com/v1');
      expect(config.moonshot.model).toBe('moonshot-v1-32k');
      expect(config.moonshot.temperature).toBe(0.5);
    });
  });

  describe('review 配置', () => {
    test('应使用默认值当环境变量未设置', () => {
      delete process.env.MAX_DIFF_LENGTH;
      delete process.env.MAX_FILE_PATCH_LENGTH;
      delete process.env.BATCH_THRESHOLD;
      delete process.env.IGNORE_PATTERNS;

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const config: AppConfig = require('../src/reviewer/config').config;

      expect(config.review.maxDiffLength).toBe(30000);
      expect(config.review.maxFilePatchLength).toBe(8000);
      expect(config.review.batchThreshold).toBe(5);
    });

    test('应使用环境变量覆盖默认值', () => {
      process.env.MAX_DIFF_LENGTH = '50000';
      process.env.MAX_FILE_PATCH_LENGTH = '10000';
      process.env.BATCH_THRESHOLD = '10';

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const config: AppConfig = require('../src/reviewer/config').config;

      expect(config.review.maxDiffLength).toBe(50000);
      expect(config.review.maxFilePatchLength).toBe(10000);
      expect(config.review.batchThreshold).toBe(10);
    });

    test('ignorePatterns 应包含默认忽略模式', () => {
      delete process.env.IGNORE_PATTERNS;

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const config: AppConfig = require('../src/reviewer/config').config;

      expect(config.review.ignorePatterns).toContain('package-lock.json');
      expect(config.review.ignorePatterns).toContain('yarn.lock');
      expect(config.review.ignorePatterns).toContain('*.min.js');
      expect(config.review.ignorePatterns).toContain('dist/');
      expect(config.review.ignorePatterns).toContain('node_modules/');
    });

    test('ignorePatterns 应合并环境变量中的自定义模式', () => {
      process.env.IGNORE_PATTERNS = 'custom.lock,*.generated.js';

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const config: AppConfig = require('../src/reviewer/config').config;

      expect(config.review.ignorePatterns).toContain('package-lock.json'); // 默认值
      expect(config.review.ignorePatterns).toContain('custom.lock'); // 自定义
      expect(config.review.ignorePatterns).toContain('*.generated.js'); // 自定义
    });

    test('ignorePatterns 应正确处理空的环境变量', () => {
      process.env.IGNORE_PATTERNS = '';

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const config: AppConfig = require('../src/reviewer/config').config;

      // 应只包含默认模式，不包含空字符串
      const emptyPatterns = config.review.ignorePatterns.filter(p => p === '');
      expect(emptyPatterns).toHaveLength(0);
      expect(config.review.ignorePatterns.length).toBeGreaterThan(0);
    });
  });

  describe('bot 配置', () => {
    test('应有正确的签名标识', () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const config: AppConfig = require('../src/reviewer/config').config;

      expect(config.bot.signature).toBe('<!-- ai-pr-reviewer -->');
      expect(config.bot.headerPrefix).toBe('## 🤖 AI 代码审查报告');
    });
  });

  describe('配置对象结构', () => {
    test('应包含所有必需的顶级配置项', () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const config: AppConfig = require('../src/reviewer/config').config;

      expect(config).toHaveProperty('moonshot');
      expect(config).toHaveProperty('review');
      expect(config).toHaveProperty('bot');
    });

    test('moonshot 配置应包含所有必需属性', () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const config: AppConfig = require('../src/reviewer/config').config;

      expect(config.moonshot).toHaveProperty('apiKey');
      expect(config.moonshot).toHaveProperty('baseURL');
      expect(config.moonshot).toHaveProperty('model');
      expect(config.moonshot).toHaveProperty('temperature');
    });

    test('review 配置应包含所有必需属性', () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const config: AppConfig = require('../src/reviewer/config').config;

      expect(config.review).toHaveProperty('maxDiffLength');
      expect(config.review).toHaveProperty('maxFilePatchLength');
      expect(config.review).toHaveProperty('batchThreshold');
      expect(config.review).toHaveProperty('ignorePatterns');
    });

    test('bot 配置应包含所有必需属性', () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const config: AppConfig = require('../src/reviewer/config').config;

      expect(config.bot).toHaveProperty('signature');
      expect(config.bot).toHaveProperty('headerPrefix');
    });
  });
});
