/**
 * Probot 入口 - 纯事件路由层
 * 只负责事件监听和分发，具体逻辑委托给 reviewer/ 模块
 */

import type { Probot } from 'probot';
import type { ProbotContext } from './reviewer/types';
import { handlePRReview } from './reviewer/review-flow';
import { deleteBotComment } from './reviewer/comments';

/**
 * PR 创建或推送新 commit 时触发审查
 */
function setupPullRequestHandlers(app: Probot): void {
  app.on(
    ['pull_request.opened', 'pull_request.synchronize', 'pull_request.reopened'],
    async (context) => {
      await handlePRReview(context as ProbotContext, app.log);
    }
  );
}

/**
 * 支持 /review 命令手动触发重新审查
 */
function setupIssueCommentHandlers(app: Probot): void {
  app.on('issue_comment.created', async (context) => {
    const comment = context.payload.comment;
    const issue = context.payload.issue;

    // 只处理 PR 上的评论，且内容为 /review
    if (!issue.pull_request) return;
    if (!comment.body || !comment.body.trim().startsWith('/review')) return;

    app.log.info(`Manual review triggered by @${comment.user.login} on PR #${issue.number}`);

    // 构造与 pull_request 事件兼容的 context
    const repo = context.repo();
    const { data: pr } = await context.octokit.pulls.get({
      ...repo,
      pull_number: issue.number,
    });

    // 添加 reaction 表示已收到命令
    await context.octokit.reactions.createForIssueComment({
      ...repo,
      comment_id: comment.id,
      content: 'eyes',
    });

    // 修改 payload 以兼容 handlePRReview
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (context.payload as any).pull_request = pr;
    await handlePRReview(context as ProbotContext, app.log);
  });
}

/**
 * PR 关闭时清理 bot 评论
 */
function setupPullRequestClosedHandler(app: Probot): void {
  app.on('pull_request.closed', async (context) => {
    const pr = context.payload.pull_request;
    const repo = context.repo();

    app.log.info(`PR #${pr.number} closed, cleaning up bot comments.`);
    try {
      await deleteBotComment(context.octokit, repo, pr.number);
    } catch (err) {
      const error = err as Error;
      app.log.warn(`Failed to clean up comments: ${error.message}`);
    }
  });
}

/**
 * Probot 应用入口
 */
export default function (app: Probot): void {
  app.log.info('AI PR Reviewer (Moonshot) is running!');

  setupPullRequestHandlers(app);
  setupIssueCommentHandlers(app);
  setupPullRequestClosedHandler(app);
}
