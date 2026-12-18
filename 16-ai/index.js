// zqf.ltd AI 对话后端：多厂商 OpenAI 兼容 API 代理 + 推荐目录
// 密钥只存 Worker Secrets，不写入代码、不暴露给前端。
// Workers AI 线路走 env.AI 绑定，无需任何密钥，为零泄露风险的首选。

const PROVIDERS = {
  // ── 首选：Cloudflare Workers AI（免密钥，与本站同架构）──
  workersai: {
    name: 'Cloudflare Workers AI',
    short: 'Workers AI',
    type: 'workers-ai',
    secret: null,
    endpoint: null,
    defaultModel: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    models: [
      '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      '@cf/meta/llama-3.1-8b-instruct-fp8-fast',
      '@cf/deepseek-ai/deepseek-r1-distill-qwen-32b',
      '@cf/qwen/qwen2.5-7b-instruct',
    ],
    tier: 'permanent',
    tierLabel: '每日免费',
    free: '每日 1 万 Neurons 免费额度，约合 100–200 次回复，每日 00:00 UTC 重置。',
    auth: '无需实名、无需密钥',
    limit: '每日 1 万 Neurons；DeepSeek V4 / GLM-5 / Kimi K2.6 等前沿模型需付费计划。',
    pros: '与本站同在 Cloudflare，零迁移、无密钥即无泄露风险，国内直连稳定。',
    cons: '每日额度有限；前沿模型不在免费范围内。',
    docs: 'https://developers.cloudflare.com/workers-ai/platform/pricing/',
    rank: 1,
    recommended: true,
    note: '本站首选线路。',
  },

  // ── 永久免费：智谱 GLM Flash ──
  zhipu: {
    name: '智谱 GLM',
    short: '智谱',
    type: 'http',
    endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    secret: 'ZHIPU_KEY',
    defaultModel: 'glm-4.7-flash',
    models: ['glm-4.7-flash', 'glm-4.6v-flash', 'glm-4.5-air'],
    tier: 'permanent',
    tierLabel: '永久免费',
    free: 'GLM-4.7-Flash（200K 上下文）、GLM-4.6V-Flash 输入/输出/缓存全免费，无到期日。',
    auth: '免费模型不强制实名；充值需实名 + 微信/支付宝',
    limit: '免费模型无每日总量上限，但受并发速率限制。',
    pros: '中文对话质量在免费档里最好，200K 上下文，OpenAI 格式直接兼容。',
    cons: '旗舰模型（GLM-5.x）按量付费。',
    docs: 'https://docs.bigmodel.cn/cn/guide/start/pricing',
    rank: 2,
    recommended: true,
    note: '追求中文质量时的次选。',
  },

  // ── 永久免费：腾讯混元 Lite ──
  hunyuan: {
    name: '腾讯混元',
    short: '混元',
    type: 'http',
    endpoint: 'https://api.hunyuan.cloud.tencent.com/v1/chat/completions',
    secret: 'HUNYUAN_KEY',
    defaultModel: 'hunyuan-lite',
    models: ['hunyuan-lite', 'hunyuan-turbos-latest'],
    tier: 'permanent',
    tierLabel: '永久免费',
    free: 'Hunyuan-Lite 永久免费、不限总量（128K–256K 上下文）；新用户另赠 100 万 Token（1 年）。',
    auth: '需腾讯云实名认证',
    limit: 'Lite 适合轻量任务，质量一般；主力模型走赠金/按量。',
    pros: '腾讯官方、国内访问极稳定，OpenAI 兼容，永久免费兜底。',
    cons: 'Lite 模型智力偏弱，复杂推理需换主力模型。',
    docs: 'https://cloud.tencent.com/document/product/1823/130053',
    rank: 3,
    recommended: true,
    note: '永久免费兜底线路。',
  },

  // ── 每日大额：火山方舟 ──
  volcano: {
    name: '火山方舟（豆包）',
    short: '火山',
    type: 'http',
    endpoint: 'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
    secret: 'VOLCANO_KEY',
    defaultModel: 'doubao-seed-1-6-flash',
    models: ['doubao-seed-1-6-flash', 'doubao-seed-1-6', 'deepseek-v3'],
    tier: 'daily',
    tierLabel: '每日大额',
    free: '实名并加入协作奖励计划后，每日最高 200 万 Token（当日有效、不累积）；新用户每模型另赠 50 万。',
    auth: '需火山引擎实名认证',
    limit: '必须在控制台逐个开通模型、并加入奖励计划，否则返回 404/计费。',
    pros: '免费额度最猛，支持豆包/DeepSeek/Kimi/GLM 等十余种模型，速度快。',
    cons: '开通配置繁琐，模型 ID 常为 Endpoint ID（ep-xxx），需按控制台填写。',
    docs: 'https://www.volcengine.com/product/ark',
    rank: 4,
    recommended: false,
    note: '额度最大，但配置最麻烦。',
  },

  // ── 免费小模型 + 赠金：硅基流动 ──
  siliconflow: {
    name: '硅基流动',
    short: '硅基',
    type: 'http',
    endpoint: 'https://api.siliconflow.cn/v1/chat/completions',
    secret: 'SILICONFLOW_KEY',
    defaultModel: 'Qwen/Qwen3-8B',
    models: ['Qwen/Qwen3-8B', 'THUDM/GLM-Z1-9B-0414', 'deepseek-ai/DeepSeek-V3'],
    tier: 'mixed',
    tierLabel: '免费小模型',
    free: '实名后部分小模型（Qwen3-8B 等）标记免费；实名另领 16 元代金券（180 天）。',
    auth: '需实名认证',
    limit: '免费模型名单会调整（对话小模型免费政策曾变动），以控制台实时标注为准。',
    pros: '模型最全、切换模型无需换 Key，同款开源模型定价低。',
    cons: '免费范围不稳定，旗舰模型付费；企业 SLA 较弱。',
    docs: 'https://cloud.siliconflow.cn/',
    rank: 5,
    recommended: false,
    note: '模型广场丰富，但免费政策多变。',
  },

  // ── 一次性赠金：DeepSeek ──
  deepseek: {
    name: 'DeepSeek',
    short: 'DS',
    type: 'http',
    endpoint: 'https://api.deepseek.com/chat/completions',
    secret: 'DEEPSEEK_KEY',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    tier: 'trial',
    tierLabel: '一次性赠金',
    free: '新开发者实名后赠约 500 万 Token（30 天有效），用完按量付费。',
    auth: '需实名认证（+86 手机号）',
    limit: '网页版/App 对话长期免费，但 API 为一次性额度。',
    pros: '推理与代码能力强，1M 上下文，缓存命中价极低。',
    cons: 'API 非长期免费，赠金到期即止。',
    docs: 'https://api-docs.deepseek.com/zh-cn/quick_start/pricing/',
    rank: 6,
    recommended: false,
    note: '一次性额度，不适合长期挂站。',
  },

  // ── 一次性赠金：阿里百炼 ──
  qwen: {
    name: '通义千问（百炼）',
    short: '千问',
    type: 'http',
    endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    secret: 'QWEN_KEY',
    defaultModel: 'qwen-plus',
    models: ['qwen-plus', 'qwen-turbo', 'qwen-flash', 'qwen-max'],
    tier: 'trial',
    tierLabel: '一次性赠金',
    free: '新用户实名后每款模型赠 100 万 Token（90 天），全系列合计宣传为 7000 万。',
    auth: '需阿里云实名认证',
    limit: '每个模型/快照额度独立、90 天有效；必须用通用 Key（sk-）才消耗免费额度。',
    pros: '中文能力强、官方文档完善，Qwen-Flash 单价低。',
    cons: '一次性额度、到期作废；网页版免费与 API 额度不互通。',
    docs: 'https://developer.aliyun.com/article/1795439',
    rank: 7,
    recommended: false,
    note: '一次性额度，适合体验。',
  },
};

// 精选结论：给前端展示的选型建议
const RECOMMENDATION = {
  headline: '结论：零成本长期挂站，选「永久免费」或「每日刷新」线路',
  summary: '你的站已部署在 Cloudflare Workers， Workers AI 免密钥、零迁移、每日 1 万 Neurons 足够一两次/天的使用；想要更好中文质量就配智谱 GLM-4.7-Flash（永久免费）；想兜底再加腾讯混元 Lite（永久免费）。一次性赠金（DeepSeek/百炼）和需繁琐开通的火山方舟，仅作体验或备用。',
  avoid: [
    'EdgeOne 边缘 AI：免费但要迁站到 EdgeOne Pages，与你现有 Cloudflare 架构冲突。',
    'MiniMax M2 官方 API 实为按量付费（约 ¥4/百万输入）；"免费"指第三方平台或 App 每日条数。',
    'OpenRouter 免费层：每天仅 50 次、国内访问不稳、可能用你的数据训练。',
  ],
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
  });
}

function isPlaceholder(key) {
  return !key || /^(your|sk-xxx|placeholder|none)/i.test(key.trim());
}

// 轻量按 IP 每日限额（复用 KV；无 KV 绑定时跳过）
async function rateOk(env, ip) {
  if (!env.AI_KV) return true;
  const day = new Date().toISOString().slice(0, 10);
  const key = `ailimit:${ip}:${day}`;
  try {
    const cur = Number((await env.AI_KV.get(key)) || 0);
    if (cur >= 120) return false;
    await env.AI_KV.put(key, String(cur + 1), { expirationTtl: 86400 });
  } catch (e) {
    // KV 异常不阻断对话
  }
  return true;
}

function providerConfigured(env, p) {
  if (p.type === 'workers-ai') return !!env.AI;
  return !isPlaceholder(env[p.secret]);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS });
    }

    // 非 API 请求交给静态资源
    if (!url.pathname.startsWith('/api/')) {
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response('Not found', { status: 404 });
    }

    // 推荐目录（公开，不暴露密钥）
    if (url.pathname === '/api/recommendation') {
      return json(RECOMMENDATION);
    }

    // 列出厂商 + 目录元数据 + 配置状态（不暴露密钥）
    if (url.pathname === '/api/providers') {
      const list = Object.entries(PROVIDERS)
        .sort((a, b) => a[1].rank - b[1].rank)
        .map(([id, p]) => ({
          id,
          name: p.name,
          short: p.short,
          type: p.type,
          models: p.models,
          defaultModel: p.defaultModel,
          configured: providerConfigured(env, p),
          tier: p.tier,
          tierLabel: p.tierLabel,
          free: p.free,
          auth: p.auth,
          limit: p.limit,
          pros: p.pros,
          cons: p.cons,
          docs: p.docs,
          rank: p.rank,
          recommended: p.recommended,
          note: p.note,
        }));
      return json({ providers: list, recommendation: RECOMMENDATION });
    }

    if (url.pathname !== '/api/chat') return json({ error: 'Not found' }, 404);
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (!(await rateOk(env, ip))) {
      return json({ error: '今日请求次数已达上限，明天再试。' }, 429);
    }

    let body;
    try {
      body = await request.json();
    } catch (e) {
      return json({ error: '请求格式错误。' }, 400);
    }

    const pid = String(body.provider || 'workersai');
    const cfg = PROVIDERS[pid];
    if (!cfg) return json({ error: '未知的厂商：' + pid }, 400);

    if (!providerConfigured(env, cfg)) {
      const hint = cfg.type === 'workers-ai'
        ? 'Workers AI 未绑定，请在 wrangler.toml 添加 [ai] binding 后重新部署。'
        : `${cfg.name} 的 API Key 尚未配置。请在 Worker 的 Secrets 中设置 ${cfg.secret}。`;
      return json({ error: hint }, 503);
    }

    const model = cfg.models.includes(body.model) ? body.model : cfg.defaultModel;
    const messages = Array.isArray(body.messages) ? body.messages.slice(-40) : [];
    if (!messages.length) return json({ error: '消息不能为空。' }, 400);

    const temperature = typeof body.temperature === 'number' ? body.temperature : 0.7;

    let upstreamBody; // 一个可读的 SSE ReadableStream
    if (cfg.type === 'workers-ai') {
      // Workers AI：env.AI.run(stream:true) 返回 Response（SSE）
      let result;
      try {
        result = await env.AI.run(model, {
          messages,
          stream: true,
          temperature,
          max_tokens: 2048,
        });
      } catch (e) {
        return json({ error: 'Workers AI 调用失败：' + (e.message || e) }, 502);
      }
      // 兼容 Response 与 ReadableStream 两种返回形态
      upstreamBody = (result && result.body && typeof result.body.getReader === 'function')
        ? result.body
        : (result && typeof result.getReader === 'function' ? result : null);
      if (!upstreamBody) {
        let text = '';
        try { text = JSON.stringify(await result.json()); } catch (e) {}
        return json({ error: 'Workers AI 未返回流式响应：' + text.slice(0, 400) }, 502);
      }
    } else {
      const key = env[cfg.secret];
      const reqBody = JSON.stringify({
        model,
        messages,
        stream: true,
        temperature,
      });
      let upstream;
      try {
        upstream = await fetch(cfg.endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + key.trim(),
          },
          body: reqBody,
        });
      } catch (e) {
        return json({ error: '连接模型服务失败：' + (e.message || e) }, 502);
      }

      if (!upstream.ok || !upstream.body) {
        let detail = '';
        try { detail = (await upstream.text()).slice(0, 600); } catch (e) {}
        let msg = `模型服务返回 HTTP ${upstream.status}`;
        try {
          const j = JSON.parse(detail);
          msg = (j.error && j.error.message) || j.message || msg;
        } catch (e) {}
        return json({ error: msg }, upstream.status === 401 || upstream.status === 403 ? 401 : 502);
      }
      upstreamBody = upstream.body;
    }

    // 把厂商 SSE 统一转成 {delta, reasoning} 事件
    // 同时兼容 OpenAI 格式(choices[0].delta.content) 与 Workers AI 格式(response)
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const stream = new ReadableStream({
      async start(controller) {
        const reader = upstreamBody.getReader();
        let buffer = '';
        let doneSent = false;
        const emit = (obj) => controller.enqueue(encoder.encode('data: ' + JSON.stringify(obj) + '\n\n'));
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let idx;
            while ((idx = buffer.indexOf('\n')) !== -1) {
              const line = buffer.slice(0, idx).trim();
              buffer = buffer.slice(idx + 1);
              if (!line.startsWith('data:')) continue;
              const data = line.slice(5).trim();
              if (data === '[DONE]') {
                doneSent = true;
                controller.enqueue(encoder.encode('data: [DONE]\n\n'));
                continue;
              }
              try {
                const j = JSON.parse(data);
                if (j.error) { emit({ error: j.error.message || '模型返回错误' }); continue; }
                // OpenAI 兼容
                const delta = (j.choices && j.choices[0] && j.choices[0].delta) || {};
                let text = delta.content || '';
                let reasoning = delta.reasoning_content || '';
                // Workers AI 原生：{"response": "..."}
                if (!text && typeof j.response === 'string') text = j.response;
                if (text || reasoning) emit({ delta: text, reasoning: reasoning });
              } catch (e) {
                // 忽略无法解析的片段
              }
            }
          }
        } catch (e) {
          emit({ error: '读取模型响应失败：' + (e.message || e) });
        } finally {
          if (!doneSent) controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        'X-Accel-Buffering': 'no',
        ...CORS,
      },
    });
  },
};
