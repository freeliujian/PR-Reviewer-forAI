/**
 * review-flow.ts 测试用例
 * 测试 fetchPRData、buildStatsFooter、handlePRReview 的完整流程
 * ai-review 和 comments 模块均通过 mock 隔离
 */

import type { Octokit, ProbotContext, Logger, Repo, PullRequestFile, ReviewStats } from '../src/reviewer/types';

// Mock 模块
jest.mock('../src/reviewer/ai-review');
jest.mock('../src/reviewer/comments');

import { handlePRReview, fetchPRData, buildStatsFooter } from '../src/reviewer/review-flow';
import { reviewPullRequest } from '../src/reviewer/ai-review';
import {
  postPendingComment,
  postReviewReport,
  postErrorComment,
} from '../src/reviewer/comments';

// 获取 mock 函数的类型
const mockedReviewPullRequest = reviewPullRequest as jest.MockedFunction<typeof reviewPullRequest>;
const mockedPostPendingComment = postPendingComment as jest.MockedFunction<typeof postPendingComment>;
const mockedPostReviewReport = postReviewReport as jest.MockedFunction<typeof postReviewReport>;
const mockedPostErrorComment = postErrorComment as jest.MockedFunction<typeof postErrorComment>;

// ----------------------------------------------------------------
// 辅助函数
// ----------------------------------------------------------------

function buildOctokit(options: {
  diff?: string;
  files?: PullRequestFile[];
  getDiffError?: Error | null;
  getFilesError?: Error | null;
} = {}): Octokit {
  const { diff = 'diff content', files = [], getDiffError = null } = options;
  return {
    pulls: {
      get: getDiffError
        ? jest.fn().mockRejectedValue(getDiffError)
        : jest.fn().mockResolvedValue({ data: diff }),
      listFiles: jest.fn().mockResolvedValue({ data: files }),
    },
    issues: {
      listComments: jest.fn(),
      createComment: jest.fn(),
      updateComment: jest.fn(),
      deleteComment: jest.fn(),
    },
    paginate: jest.fn(),
  } as unknown as Octokit;
}

function buildContext(options: {
  diff?: string;
  files?: PullRequestFile[];
  prNumber?: number;
  prTitle?: string;
  prBody?: string | null;
  getDiffError?: Error | null;
} = {}): ProbotContext {
  const { diff = 'diff content', files = [], prNumber = 1, prTitle = 'Test PR', prBody = 'PR body', getDiffError = null } = options;
  const octokit = buildOctokit({ diff, files, getDiffError });
  return {
    octokit,
    repo: jest.fn().mockReturnValue({ owner: 'owner', repo: 'repo' }),
    payload: {
      pull_request: { number: prNumber, title: prTitle, body: prBody },
    },
  } as unknown as ProbotContext;
}

const mockLog: Logger = {
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
};

beforeEach(() => {
  jest.clearAllMocks();

  // 默认 mock 返回值
  mockedPostPendingComment.mockResolvedValue(1);
  mockedPostReviewReport.mockResolvedValue(1);
  mockedPostErrorComment.mockResolvedValue(1);
  mockedReviewPullRequest.mockResolvedValue({
    result: 'AI review output',
    stats: { mode: 'whole', fileCount: 2, truncated: false },
  });
});

// -------------------------------------------------------------------
describe('fetchPRData', () => {
  test('应并发获取 diff 和文件列表', async () => {
    const octokit = buildOctokit({ diff: 'some diff', files: [{ filename: 'a.js', status: 'modified', patch: 'patch' }] });
    const repo: Repo = { owner: 'o', repo: 'r' };

    const result = await fetchPRData(octokit, repo, 42);

    expect(octokit.pulls.get).toHaveBeenCalledWith(
      expect.objectContaining({ pull_number: 42, owner: 'o', repo: 'r' })
    );
    expect(octokit.pulls.listFiles).toHaveBeenCalledWith(
      expect.objectContaining({ pull_number: 42 })
    );
    expect(result.diff).toBe('some diff');
    expect(result.files).toEqual([{ filename: 'a.js', status: 'modified', patch: 'patch' }]);
  });

  test('应请求 diff 格式', async () => {
    const octokit = buildOctokit();
    await fetchPRData(octokit, { owner: 'o', repo: 'r' }, 1);

    expect(octokit.pulls.get).toHaveBeenCalledWith(
      expect.objectContaining({ mediaType: { format: 'diff' } })
    );
  });

  test('应请求每页 100 个文件', async () => {
    const octokit = buildOctokit();
    await fetchPRData(octokit, { owner: 'o', repo: 'r' }, 1);

    expect(octokit.pulls.listFiles).toHaveBeenCalledWith(
      expect.objectContaining({ per_page: 100 })
    );
  });

  test('API 失败时应抛出错误', async () => {
    const octokit = buildOctokit({ getDiffError: new Error('Network error') });

    await expect(fetchPRData(octokit, { owner: 'o', repo: 'r' }, 1)).rejects.toThrow('Network error');
  });
});

// -------------------------------------------------------------------
describe('buildStatsFooter', () => {
  test('batch 模式应显示"按文件分批"', () => {
    const stats: ReviewStats = { mode: 'batch', fileCount: 6, reviewed: 6 };
    const footer = buildStatsFooter(stats);
    expect(footer).toContain('按文件分批');
    expect(footer).toContain('6');
  });

  test('whole 模式应显示"整体 diff"', () => {
    const stats: ReviewStats = { mode: 'whole', fileCount: 3, truncated: false };
    const footer = buildStatsFooter(stats);
    expect(footer).toContain('整体 diff');
  });

  test('truncated 为 true 时应显示截断警告', () => {
    const stats: ReviewStats = { mode: 'whole', fileCount: 1, truncated: true };
    const footer = buildStatsFooter(stats);
    expect(footer).toContain('截断');
  });

  test('truncated 为 false 时不应显示截断警告', () => {
    const stats: ReviewStats = { mode: 'whole', fileCount: 1, truncated: false };
    const footer = buildStatsFooter(stats);
    expect(footer).not.toContain('截断');
  });

  test('reviewed 字段存在时应显示已审查文件数', () => {
    const stats: ReviewStats = { mode: 'batch', fileCount: 8, reviewed: 8 };
    const footer = buildStatsFooter(stats);
    expect(footer).toContain('8');
  });

  test('footer 应包裹在 <details> 标签中', () => {
    const stats: ReviewStats = { mode: 'whole', fileCount: 1, truncated: false };
    const footer = buildStatsFooter(stats);
    expect(footer).toContain('<details>');
    expect(footer).toContain('</details>');
  });

  test('skipped 模式应正确显示', () => {
    const stats: ReviewStats = { mode: 'skipped', fileCount: 0 };
    const footer = buildStatsFooter(stats);
    expect(footer).toContain('审查文件数: 0');
  });
});

// -------------------------------------------------------------------
describe('handlePRReview', () => {
  test('正常流程应依次调用：占位评论 -> AI 审查 -> 发布报告', async () => {
    const context = buildContext();

    await handlePRReview(context, mockLog);

    expect(mockedPostPendingComment).toHaveBeenCalledTimes(1);
    expect(mockedReviewPullRequest).toHaveBeenCalledTimes(1);
    expect(mockedPostReviewReport).toHaveBeenCalledTimes(1);
    expect(mockedPostErrorComment).not.toHaveBeenCalled();
  });

  test('应将 PR 标题和正文传入 AI 审查', async () => {
    const context = buildContext({ prTitle: 'My Feature', prBody: 'Adds feature X' });

    await handlePRReview(context, mockLog);

    expect(mockedReviewPullRequest).toHaveBeenCalledWith(
      expect.objectContaining({ prTitle: 'My Feature', prBody: 'Adds feature X' })
    );
  });

  test('获取 PR 数据失败时应发布错误评论并提前返回', async () => {
    const context = buildContext({ getDiffError: new Error('API rate limit') });

    await handlePRReview(context, mockLog);

    expect(mockedPostErrorComment).toHaveBeenCalledTimes(1);
    const errMsg = mockedPostErrorComment.mock.calls[0][3];
    expect(errMsg).toContain('API rate limit');
    expect(mockedReviewPullRequest).not.toHaveBeenCalled();
    expect(mockedPostReviewReport).not.toHaveBeenCalled();
  });

  test('diff 为空时应发布无需审查的提示并提前返回', async () => {
    const octokit = buildOctokit({ diff: '   ', files: [] });
    const context = {
      octokit,
      repo: jest.fn().mockReturnValue({ owner: 'o', repo: 'r' }),
      payload: { pull_request: { number: 1, title: 'T', body: '' as string | null } },
    } as unknown as ProbotContext;

    await handlePRReview(context, mockLog);

    expect(mockedPostReviewReport).toHaveBeenCalledTimes(1);
    const report = mockedPostReviewReport.mock.calls[0][3];
    expect(report).toContain('没有代码变更');
    expect(mockedReviewPullRequest).not.toHaveBeenCalled();
  });

  test('diff 为空字符串时应发布无需审查的提示', async () => {
    const octokit = buildOctokit({ diff: '', files: [] });
    const context = {
      octokit,
      repo: jest.fn().mockReturnValue({ owner: 'o', repo: 'r' }),
      payload: { pull_request: { number: 1, title: 'T', body: '' as string | null } },
    } as unknown as ProbotContext;

    await handlePRReview(context, mockLog);

    const report = mockedPostReviewReport.mock.calls[0][3];
    expect(report).toContain('没有代码变更');
  });

  test('AI 审查失败时应发布错误评论并提前返回', async () => {
    mockedReviewPullRequest.mockRejectedValue(new Error('Moonshot timeout'));
    const context = buildContext();

    await handlePRReview(context, mockLog);

    expect(mockedPostErrorComment).toHaveBeenCalledTimes(1);
    const errMsg = mockedPostErrorComment.mock.calls[0][3];
    expect(errMsg).toContain('Moonshot timeout');
    expect(mockedPostReviewReport).not.toHaveBeenCalled();
  });

  test('应将 AI 审查结果传递给 postReviewReport', async () => {
    mockedReviewPullRequest.mockResolvedValue({
      result: 'Detailed review content',
      stats: { mode: 'whole', fileCount: 1, truncated: false },
    });
    const context = buildContext();

    await handlePRReview(context, mockLog);

    const reportArg = mockedPostReviewReport.mock.calls[0][3];
    expect(reportArg).toBe('Detailed review content');
  });

  test('应将正确的 repo 信息传递给各评论函数', async () => {
    const context = buildContext();

    await handlePRReview(context, mockLog);

    expect(mockedPostPendingComment.mock.calls[0][1]).toEqual({ owner: 'owner', repo: 'repo' });
    expect(mockedPostReviewReport.mock.calls[0][1]).toEqual({ owner: 'owner', repo: 'repo' });
  });

  test('应将 PR number 传递给各评论函数', async () => {
    const context = buildContext({ prNumber: 88 });

    await handlePRReview(context, mockLog);

    expect(mockedPostPendingComment.mock.calls[0][2]).toBe(88);
    expect(mockedPostReviewReport.mock.calls[0][2]).toBe(88);
  });

  test('应在获取数据失败时记录错误日志', async () => {
    const context = buildContext({ getDiffError: new Error('fail') });

    await handlePRReview(context, mockLog);

    expect(mockLog.error).toHaveBeenCalled();
  });

  test('应在 AI 审查失败时记录错误日志', async () => {
    mockedReviewPullRequest.mockRejectedValue(new Error('AI error'));
    const context = buildContext();

    await handlePRReview(context, mockLog);

    expect(mockLog.error).toHaveBeenCalled();
  });

  test('流程成功时应记录完成日志', async () => {
    const context = buildContext();

    await handlePRReview(context, mockLog);

    expect(mockLog.info).toHaveBeenCalledWith(expect.stringContaining('completed'));
  });
});
