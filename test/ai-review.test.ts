/**
 * ai-review.ts 测试用例
 * 测试文件过滤、模式匹配、审查模式选择等逻辑
 * AI 调用通过 mock openai 模块隔离
 */

import type { PullRequestFile, ReviewResult } from '../src/reviewer/types';

// 设置测试环境变量
process.env.MOONSHOT_API_KEY = 'test-api-key';

// mock openai，避免真实 API 调用
jest.mock('openai', () => {
  return jest.fn().mockImplementation(() => ({
    chat: {
      completions: {
        create: jest.fn().mockResolvedValue({
          choices: [{ message: { content: 'mocked AI review result' } }],
        }),
      },
    },
  }));
});

import { reviewPullRequest, shouldIgnoreFile, filterFiles } from '../src/reviewer/ai-review';
import { config } from '../src/reviewer/config';

// 构造测试用的文件对象
function makeFile(
  filename: string,
  options: { status?: PullRequestFile['status']; patch?: string } = {}
): PullRequestFile {
  return {
    filename,
    status: options.status || 'modified',
    patch: options.patch || '@@ -1,3 +1,4 @@\n+new line',
  };
}

// -------------------------------------------------------------------
describe('shouldIgnoreFile', () => {
  test('应忽略 package-lock.json', () => {
    expect(shouldIgnoreFile('package-lock.json')).toBe(true);
  });

  test('应忽略 yarn.lock', () => {
    expect(shouldIgnoreFile('yarn.lock')).toBe(true);
  });

  test('应忽略 pnpm-lock.yaml', () => {
    expect(shouldIgnoreFile('pnpm-lock.yaml')).toBe(true);
  });

  test('应忽略 .min.js 文件', () => {
    expect(shouldIgnoreFile('bundle.min.js')).toBe(true);
    expect(shouldIgnoreFile('vendor.min.js')).toBe(true);
  });

  test('应忽略 .min.css 文件', () => {
    expect(shouldIgnoreFile('style.min.css')).toBe(true);
  });

  test('应忽略 .map 文件', () => {
    expect(shouldIgnoreFile('bundle.js.map')).toBe(true);
  });

  test('应忽略 .snap 文件', () => {
    expect(shouldIgnoreFile('component.test.js.snap')).toBe(true);
  });

  test('应忽略 dist/ 目录下的文件', () => {
    expect(shouldIgnoreFile('dist/bundle.js')).toBe(true);
    expect(shouldIgnoreFile('dist/index.html')).toBe(true);
  });

  test('应忽略 build/ 目录下的文件', () => {
    expect(shouldIgnoreFile('build/output.js')).toBe(true);
  });

  test('应忽略 node_modules/ 目录下的文件', () => {
    expect(shouldIgnoreFile('node_modules/lodash/index.js')).toBe(true);
  });

  test('应忽略 .git/ 目录下的文件', () => {
    expect(shouldIgnoreFile('.git/config')).toBe(true);
  });

  test('不应忽略普通 .js 源文件', () => {
    expect(shouldIgnoreFile('src/index.js')).toBe(false);
    expect(shouldIgnoreFile('lib/utils.js')).toBe(false);
  });

  test('不应忽略 .ts 文件', () => {
    expect(shouldIgnoreFile('src/app.ts')).toBe(false);
  });

  test('不应忽略 .py 文件', () => {
    expect(shouldIgnoreFile('main.py')).toBe(false);
  });

  test('不应忽略项目根目录的 README.md', () => {
    expect(shouldIgnoreFile('README.md')).toBe(false);
  });

  test('名称含有 dist 但不在 dist/ 目录下的文件不应被忽略', () => {
    // 'distribution.js' 不以 dist/ 开头，不应被忽略
    expect(shouldIgnoreFile('distribution.js')).toBe(false);
  });
});

// -------------------------------------------------------------------
describe('filterFiles', () => {
  test('应过滤掉没有 patch 的文件', () => {
    const files: PullRequestFile[] = [
      { filename: 'src/a.js', status: 'modified', patch: '@@ diff @@' },
      { filename: 'src/b.js', status: 'modified', patch: null },
      { filename: 'src/c.js', status: 'modified' } as PullRequestFile, // 无 patch 属性
    ];

    const result = filterFiles(files);

    expect(result).toHaveLength(1);
    expect(result[0].filename).toBe('src/a.js');
  });

  test('应过滤掉状态为 removed 的文件', () => {
    const files = [
      makeFile('src/a.js', { status: 'modified' }),
      makeFile('src/b.js', { status: 'removed' }),
      makeFile('src/c.js', { status: 'added' }),
    ];

    const result = filterFiles(files);

    const filenames = result.map(f => f.filename);
    expect(filenames).toContain('src/a.js');
    expect(filenames).not.toContain('src/b.js');
    expect(filenames).toContain('src/c.js');
  });

  test('应过滤掉应忽略的文件', () => {
    const files = [
      makeFile('src/index.js'),
      makeFile('package-lock.json'),
      makeFile('dist/bundle.js'),
    ];

    const result = filterFiles(files);

    expect(result).toHaveLength(1);
    expect(result[0].filename).toBe('src/index.js');
  });

  test('空列表应返回空数组', () => {
    expect(filterFiles([])).toEqual([]);
  });

  test('所有文件均被忽略时应返回空数组', () => {
    const files = [makeFile('package-lock.json'), makeFile('yarn.lock')];
    expect(filterFiles(files)).toHaveLength(0);
  });

  test('应同时过滤多种条件', () => {
    const files: PullRequestFile[] = [
      makeFile('src/app.js'),                             // 保留
      makeFile('dist/output.js'),                         // 忽略（目录）
      makeFile('src/removed.js', { status: 'removed' }),  // 忽略（removed）
      makeFile('package-lock.json'),                      // 忽略（锁文件）
      { filename: 'src/no-patch.js', status: 'modified', patch: null }, // 忽略（无 patch）
    ];

    const result = filterFiles(files);

    expect(result).toHaveLength(1);
    expect(result[0].filename).toBe('src/app.js');
  });
});

// -------------------------------------------------------------------
describe('reviewPullRequest', () => {
  const baseInput = {
    diff: 'diff --git a/src/index.js b/src/index.js\n+new line',
    prTitle: 'Test PR',
    prBody: 'This is a test PR' as string | null,
  };

  test('当所有文件均被过滤时应返回跳过结果', async () => {
    const files = [makeFile('package-lock.json'), makeFile('yarn.lock')];

    const result: ReviewResult = await reviewPullRequest({ ...baseInput, files });

    expect(result.stats.mode).toBe('skipped');
    expect(result.stats.fileCount).toBe(0);
    expect(result.result).toContain('跳过');
  });

  test('文件数不超过阈值时应使用整体 diff 模式', async () => {
    // batchThreshold 默认 5，创建 3 个文件
    const files = [
      makeFile('src/a.js'),
      makeFile('src/b.js'),
      makeFile('src/c.js'),
    ];

    const result = await reviewPullRequest({ ...baseInput, files });

    expect(result.stats.mode).toBe('whole');
    expect(result.result).toBe('mocked AI review result');
  });

  test('文件数超过阈值时应使用批量审查模式', async () => {
    // batchThreshold 默认 5，创建 6 个文件触发批量模式
    const files = Array.from({ length: 6 }, (_, i) => makeFile(`src/file${i}.js`));

    const result = await reviewPullRequest({ ...baseInput, files });

    expect(result.stats.mode).toBe('batch');
    expect(result.stats.fileCount).toBe(6);
    if (result.stats.mode === 'batch') {
      expect(result.stats.reviewed).toBe(6);
    }
  });

  test('整体模式返回的 stats 应包含 truncated 字段', async () => {
    const files = [makeFile('src/a.js')];

    const result = await reviewPullRequest({ ...baseInput, files });

    expect(result.stats).toHaveProperty('truncated');
  });

  test('整体模式应标记截断状态当 diff 超过限制', async () => {
    const longDiff = 'x'.repeat(config.review.maxDiffLength + 100);
    const files = [makeFile('src/a.js')];

    const result = await reviewPullRequest({ ...baseInput, diff: longDiff, files });

    if (result.stats.mode === 'whole') {
      expect(result.stats.truncated).toBe(true);
    }
  });

  test('diff 未超过限制时 truncated 应为 false', async () => {
    const shortDiff = 'diff --git a/src/a.js';
    const files = [makeFile('src/a.js')];

    const result = await reviewPullRequest({ ...baseInput, diff: shortDiff, files });

    if (result.stats.mode === 'whole') {
      expect(result.stats.truncated).toBe(false);
    }
  });

  test('批量模式的 stats 应包含 reviewed 字段', async () => {
    const files = Array.from({ length: 6 }, (_, i) => makeFile(`src/file${i}.js`));

    const result = await reviewPullRequest({ ...baseInput, files });

    expect(result.stats).toHaveProperty('reviewed');
  });

  test('prBody 为 null 时不应抛出错误', async () => {
    const files = [makeFile('src/a.js')];

    await expect(
      reviewPullRequest({ ...baseInput, prBody: null, files })
    ).resolves.not.toThrow();
  });

  test('应返回 AI 的审查内容', async () => {
    const files = [makeFile('src/a.js')];

    const result = await reviewPullRequest({ ...baseInput, files });

    expect(result.result).toBe('mocked AI review result');
  });
});
