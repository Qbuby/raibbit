/* =========================================================================
   AI 代理拦截器：把页面里所有发往外部大模型 API 的请求改道到本地 /api/ai/*。
   这样 API key 只留在服务器环境变量，前端 HTML 不再持有 key。

   - 线上：/api/ai/status 报告 configured=true → 全部走本地代理（前端零 key）
   - 登录用户通过站内令牌访问代理。
   本脚本必须最先注入（在所有原型脚本之前），这样后续 fetch 都被包装。
   ========================================================================= */
(() => {
  "use strict";
  const nativeFetch = window.fetch.bind(window);
  let statusPromise = null;

  function getStatus() {
    if (!statusPromise) {
      statusPromise = nativeFetch("/api/ai/status")
        .then((r) => r.json())
        .catch(() => ({ configured: false, browserFallback: false, browserKey: "", model: "", imgModel: "" }));
    }
    return statusPromise;
  }
  window.__AI_STATUS = getStatus();
  getStatus().then((st) => {
    window.__AI_CONFIGURED = !!st.configured;
    window.__AI_FALLBACK = !!(st.browserFallback && st.browserKey);
  });

  const isAiUrl = (u) =>
    /(api\.x\.ai|api\.openai\.com|api\.anthropic\.com)/i.test(u) &&
    /(chat\/completions|\/messages|images\/generations|images\/edits)/i.test(u);
  const isImage = (u) => /images\/(generations|edits)/i.test(u);

  function fileToDataUrl(file) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result));
      fr.onerror = rej;
      fr.readAsDataURL(file);
    });
  }

  window.fetch = async function (input, init) {
    const u = typeof input === "string" ? input : (input && input.url) || "";
    if (!isAiUrl(u)) return nativeFetch(input, init);

    const st = await getStatus();
    const fallback = () => {
      const headers = new Headers((init && init.headers) || {});
      if (st.browserKey && !headers.get("authorization") && !headers.get("x-api-key")) {
        headers.set("authorization", "Bearer " + st.browserKey);
      }
      return nativeFetch(input, Object.assign({}, init, { headers }));
    };

    // 代理没配好 → 浏览器兜底（本机开发）
    if (!st.configured) return fallback();

    const image = isImage(u);
    const raw = init && init.body;
    let proxyBody = null;

    if (typeof raw === "string") {
      try {
        const b = JSON.parse(raw);
        if (image) {
          proxyBody = {
            model: b.model, prompt: b.prompt, size: b.size,
            edits: /images\/edits/.test(u)
          };
          if (b.image && b.image.url) { proxyBody.image = b.image.url; proxyBody.edits = true; }
          for (const k of ["aspect_ratio", "resolution", "response_format"]) if (b[k] !== undefined) proxyBody[k] = b[k];
          // imgExtra 已在原 body 里合并过，这里把整包 extra 交给服务端再合并一次也无害
        } else {
          proxyBody = b; // chat / completions：OpenAI 格式原样透传
        }
      } catch (e) { return fallback(); }
    } else if (raw instanceof FormData) {
      // OpenAI 兼容图生图：multipart → data URI
      proxyBody = { model: raw.get("model"), prompt: raw.get("prompt"), size: raw.get("size"), edits: true };
      const f = raw.get("image");
      if (f && typeof f.arrayBuffer === "function") {
        try { proxyBody.image = await fileToDataUrl(f); } catch (e) { return fallback(); }
      }
    } else {
      return fallback();
    }

    try {
      const headers = { "content-type": "application/json" };
      try {
        const session = localStorage.getItem("raibbit_auth_token");
        if (session) headers.authorization = "Bearer " + session;
      } catch {}
      const resp = await nativeFetch("/api/ai/" + (image ? "image" : "chat"), {
        method: "POST",
        headers,
        body: JSON.stringify(proxyBody),
        signal: init && init.signal
      });
      // 代理返回明确错误（如 503 未配置 key）→ 有兜底就退回直连
      if (!resp.ok && st.browserFallback && resp.status >= 500) return fallback();
      return resp;
    } catch (e) {
      if (st.browserFallback) return fallback();
      throw e;
    }
  };
})();
