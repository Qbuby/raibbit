
      /* =====================================================================
         封面生成补丁（xAI /v1/images/edits + 参考图）
         原型 agentGenerateCover 直接发 {size}，xAI 会 HTTP 400；统一改成走
         agentBuildImageBody()。有参考图时：
           xAI        → POST /v1/images/edits，JSON {image:{url:dataURI}, ...}
           OpenAI兼容 → POST /v1/images/edits，multipart/form-data（image 文件 + prompt/model/n/size）
         无参考图仍走原 /images/generations。
         ===================================================================== */
      /** 从 dataURL / 远程 URL 取 base64（不含 data:..., 前缀） */
      function cvB64(src) {
        const s = String(src || "");
        const i = s.indexOf(",");
        return i >= 0 ? s.slice(i + 1) : s;
      }

      /** 强制把生成结果应用为封面（复用原型的落图逻辑） */
      async function cvApplyGeneratedImage(src) {
        await new Promise((res, rej) => {
          const img = new Image();
          img.onload = () => {
            state.coverImg = img;
            state.coverDataUrl = src;
            state.coverName = "AI生成封面";
            state.coverEnabled = true;
            if (state.autoDualOnCover) state.layoutStyle = "cover-dual-body";
            seekTo(0); syncAllUI(); renderFrame();
            const pv = $("agentCoverPreview");
            if (pv) { pv.src = src; pv.classList.add("show"); }
            res();
          };
          img.onerror = () => rej(new Error("封面图片解码失败"));
          img.src = src;
        });
      }

      /** 参考图生成：返回 dataURL */
      async function cvGenerateWithRef(prompt, refDataUrl) {
        agentReadUI();
        if (!agentCfg.imgBase || !agentCfg.imgModel || (!agentCfg.imgKey && !window.__AI_CONFIGURED)) throw new Error("请先在「AI」标签页配置生图模型的 Base URL / Key / 模型名");
        const p = String(prompt || "").trim();
        if (!p) throw new Error("请填写封面提示词");
        const isXai = agentIsXaiImage();
        const path = "/images/edits";

        let resp;
        if (isXai) {
          // xAI 明确要求 application/json，image.url 收 data URI；尺寸用 aspect_ratio/resolution
          const m = XAI_SIZE_MAP[agentCfg.imgSize] || { aspect_ratio: "9:16", resolution: "1k" };
          const body = {
            model: agentCfg.imgModel, prompt: p, n: 1,
            image: { url: refDataUrl },
            aspect_ratio: m.aspect_ratio, resolution: m.resolution,
            response_format: "b64_json"
          };
          if (agentCfg.imgExtra) {
            try { Object.assign(body, JSON.parse(agentCfg.imgExtra)); }
            catch (e) { throw new Error("附加请求参数不是合法 JSON"); }
          }
          resp = await agentFetchJson(agentJoinUrl(agentCfg.imgBase, path),
            { Authorization: "Bearer " + agentCfg.imgKey }, body, null);
        } else {
          // OpenAI 兼容的 images.edit 收 multipart/form-data
          const blob = await (await fetch(refDataUrl)).blob();
          const fd = new FormData();
          fd.append("image", blob, "reference.png");
          fd.append("prompt", p);
          fd.append("model", agentCfg.imgModel);
          fd.append("n", "1");
          fd.append("size", agentCfg.imgSize);
          const r = await fetch(agentJoinUrl(agentCfg.imgBase, path), {
            method: "POST",
            headers: { Authorization: "Bearer " + agentCfg.imgKey },
            body: fd
          });
          const txt = await r.text();
          if (!r.ok) {
            let msg = txt.slice(0, 400);
            try { const j = JSON.parse(txt); msg = (j.error && (j.error.message || j.error)) || msg; } catch (e) {}
            throw new Error(`HTTP ${r.status}：${msg}`);
          }
          resp = JSON.parse(txt);
        }
        let src = agentExtractImage(resp);
        if (!src) throw new Error("响应中未找到图片数据");
        if (!src.startsWith("data:")) src = "data:image/png;base64," + cvB64(src);
        // b64_json 是不带前缀的裸 base64，补上前缀
        if (!src.includes(",")) src = "data:image/png;base64," + src;
        return src;
      }
