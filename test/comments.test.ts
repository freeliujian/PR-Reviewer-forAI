/**
 * comments.ts 测试用例
 * 测试所有评论管理函数，使用 mock octokit
 */

import {
  findBotComment,
  postOrUpdateComment,
  postPendingComment,
  postReviewReport,
  postErrorComment,
  deleteBotComment,
} from '../src/reviewer/comments';
import type { Octokit, Comment, Repo } from '../src/reviewer/types';
import { config } from '../src/reviewer/config';

// 构造 mock octokit
function buildOctokit(options: { comments?: Comment[]; createId?: number } = {}): Octokit {
  const { comments = [], createId = 999 } = options;
  return {
    paginate: jest.fn().mockResolvedValue(comments),
    issues: {
      listComments: jest.fn(),
      createComment: jest.fn().mockResolvedValue({ data: { id: createId } }),
      updateComment: jest.fn().mockResolvedValue({}),
      deleteComment: jest.fn().mockResolvedValue({}),
    },
    pulls: {
      get: jest.fn(),
      listFiles: jest.fn(),
    },
  } as unknown as Octokit;
}

const REPO: Repo = { owner: 'test-owner', repo: 'test-repo' };
const ISSUE_NUMBER = 42;

// -------------------------------------------------------------------
describe('findBotComment', () => {
  test('应返回含有 bot 签名的评论', async () => {
    const botComment: Comment = { id: 1, body: `${config.bot.signature}\nsome content` };
    const octokit = buildOctokit({ comments: [{ id: 0, body: 'other' }, botComment] });

    const result = await findBotComment(octokit, REPO, ISSUE_NUMBER);

    expect(result).toBe(botComment);
  });

  test('当不存在 bot 评论时应返回 undefined', async () => {
    const octokit = buildOctokit({ comments: [{ id: 1, body: 'normal comment' }] });

    const result = await findBotComment(octokit, REPO, ISSUE_NUMBER);

    expect(result).toBeUndefined();
  });

  test('当评论列表为空时应返回 undefined', async () => {
    const octokit = buildOctokit({ comments: [] });

    const result = await findBotComment(octokit, REPO, ISSUE_NUMBER);

    expect(result).toBeUndefined();
  });

  test('应正确传递分页参数', async () => {
    const octokit = buildOctokit();

    await findBotComment(octokit, REPO, ISSUE_NUMBER);

    expect(octokit.paginate).toHaveBeenCalledWith(
      octokit.issues.listComments,
      expect.objectContaining({
        owner: 'test-owner',
        repo: 'test-repo',
        issue_number: ISSUE_NUMBER,
        per_page: 100,
      })
    );
  });

  test('应忽略 body 为 null 的评论', async () => {
    const octokit = buildOctokit({ comments: [{ id: 1, body: null }] });

    const result = await findBotComment(octokit, REPO, ISSUE_NUMBER);

    expect(result).toBeUndefined();
  });
});

// -------------------------------------------------------------------
describe('postOrUpdateComment', () => {
  test('当不存在旧评论时应创建新评论', async () => {
    const octokit = buildOctokit({ comments: [], createId: 123 });

    const id = await postOrUpdateComment(octokit, REPO, ISSUE_NUMBER, 'hello');

    expect(octokit.issues.createComment).toHaveBeenCalledWith(
      expect.objectContaining({
        issue_number: ISSUE_NUMBER,
        body: expect.stringContaining('hello'),
      })
    );
    expect(octokit.issues.updateComment).not.toHaveBeenCalled();
    expect(id).toBe(123);
  });

  test('当已存在 bot 评论时应更新而非创建', async () => {
    const existingComment: Comment = { id: 77, body: `${config.bot.signature}\nold content` };
    const octokit = buildOctokit({ comments: [existingComment] });

    const id = await postOrUpdateComment(octokit, REPO, ISSUE_NUMBER, 'new content');

    expect(octokit.issues.updateComment).toHaveBeenCalledWith(
      expect.objectContaining({ comment_id: 77 })
    );
    expect(octokit.issues.createComment).not.toHaveBeenCalled();
    expect(id).toBe(77);
  });

  test('评论内容应包含 bot 签名', async () => {
    const octokit = buildOctokit({ comments: [] });

    await postOrUpdateComment(octokit, REPO, ISSUE_NUMBER, 'test body');

    const call = (octokit.issues.createComment as jest.Mock).mock.calls[0][0];
    expect(call.body).toContain(config.bot.signature);
  });

  test('评论内容应包含传入的正文', async () => {
    const octokit = buildOctokit({ comments: [] });

    await postOrUpdateComment(octokit, REPO, ISSUE_NUMBER, 'custom content');

    const call = (octokit.issues.createComment as jest.Mock).mock.calls[0][0];
    expect(call.body).toContain('custom content');
  });
});

// -------------------------------------------------------------------
describe('postPendingComment', () => {
  test('应发布包含"正在审查"提示的评论', async () => {
    const octokit = buildOctokit({ comments: [] });

    await postPendingComment(octokit, REPO, ISSUE_NUMBER);

    const call = (octokit.issues.createComment as jest.Mock).mock.calls[0][0];
    expect(call.body).toContain('正在审查');
    expect(call.body).toContain('Moonshot AI');
  });

  test('应包含 bot 头部标题', async () => {
    const octokit = buildOctokit({ comments: [] });

    await postPendingComment(octokit, REPO, ISSUE_NUMBER);

    const call = (octokit.issues.createComment as jest.Mock).mock.calls[0][0];
    expect(call.body).toContain(config.bot.headerPrefix);
  });
});

// -------------------------------------------------------------------
describe('postReviewReport', () => {
  test('应将审查报告内容包含在评论中', async () => {
    const octokit = buildOctokit({ comments: [] });

    await postReviewReport(octokit, REPO, ISSUE_NUMBER, '**审查结果**');

    const call = (octokit.issues.createComment as jest.Mock).mock.calls[0][0];
    expect(call.body).toContain('**审查结果**');
  });

  test('应包含 bot 标题和来源说明', async () => {
    const octokit = buildOctokit({ comments: [] });

    await postReviewReport(octokit, REPO, ISSUE_NUMBER, 'report content');

    const call = (octokit.issues.createComment as jest.Mock).mock.calls[0][0];
    expect(call.body).toContain(config.bot.headerPrefix);
    expect(call.body).toContain('Moonshot AI');
    expect(call.body).toContain('仅供参考');
  });

  test('传入 extra 参数时应附加到评论末尾', async () => {
    const octokit = buildOctokit({ comments: [] });

    await postReviewReport(octokit, REPO, ISSUE_NUMBER, 'report', '附加信息');

    const call = (octokit.issues.createComment as jest.Mock).mock.calls[0][0];
    expect(call.body).toContain('附加信息');
  });

  test('不传入 extra 参数时评论中不应出现附加分隔符', async () => {
    const octokit = buildOctokit({ comments: [] });

    await postReviewReport(octokit, REPO, ISSUE_NUMBER, 'report');

    const call = (octokit.issues.createComment as jest.Mock).mock.calls[0][0];
    // footer 为空时不应追加多余的 ---
    const parts = call.body.split('---');
    // 只有 header 那一条分割线
    expect(parts.length).toBe(2);
  });
});

// -------------------------------------------------------------------
describe('postErrorComment', () => {
  test('应在评论中包含错误信息', async () => {
    const octokit = buildOctokit({ comments: [] });

    await postErrorComment(octokit, REPO, ISSUE_NUMBER, 'Connection refused');

    const call = (octokit.issues.createComment as jest.Mock).mock.calls[0][0];
    expect(call.body).toContain('Connection refused');
    expect(call.body).toContain('审查失败');
  });

  test('应提示检查 API Key 配置', async () => {
    const octokit = buildOctokit({ comments: [] });

    await postErrorComment(octokit, REPO, ISSUE_NUMBER, 'Unauthorized');

    const call = (octokit.issues.createComment as jest.Mock).mock.calls[0][0];
    expect(call.body).toContain('MOONSHOT_API_KEY');
  });

  test('应包含 bot 标题', async () => {
    const octokit = buildOctokit({ comments: [] });

    await postErrorComment(octokit, REPO, ISSUE_NUMBER, 'error msg');

    const call = (octokit.issues.createComment as jest.Mock).mock.calls[0][0];
    expect(call.body).toContain(config.bot.headerPrefix);
  });
});

// -------------------------------------------------------------------
describe('deleteBotComment', () => {
  test('存在 bot 评论时应调用删除接口', async () => {
    const botComment: Comment = { id: 55, body: `${config.bot.signature}\ncontent` };
    const octokit = buildOctokit({ comments: [botComment] });

    await deleteBotComment(octokit, REPO, ISSUE_NUMBER);

    expect(octokit.issues.deleteComment).toHaveBeenCalledWith(
      expect.objectContaining({ comment_id: 55 })
    );
  });

  test('不存在 bot 评论时不应调用删除接口', async () => {
    const octokit = buildOctokit({ comments: [] });

    await deleteBotComment(octokit, REPO, ISSUE_NUMBER);

    expect(octokit.issues.deleteComment).not.toHaveBeenCalled();
  });

  test('删除时应传入正确的 repo 信息', async () => {
    const botComment: Comment = { id: 88, body: `${config.bot.signature}\ncontent` };
    const octokit = buildOctokit({ comments: [botComment] });

    await deleteBotComment(octokit, REPO, ISSUE_NUMBER);

    expect(octokit.issues.deleteComment).toHaveBeenCalledWith(
      expect.objectContaining({ owner: 'test-owner', repo: 'test-repo' })
    );
  });
});
