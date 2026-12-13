      /* =====================================================================
         xAI 生图适配补丁
         现象：xAI 现行 POST /v1/images/generations 明确拒绝 size 参数
               （HTTP 400：Argument not supported: size）
         原因：size 是旧 grok-2-image 时代的字段；现行接口用 aspect_ratio + resolution。
         处理：检测到 xAI 时改发 aspect_ratio/resolution，并直接取 b64_json，
               省掉对临时图片 URL 的二次跨域下载（否则封面会卡在「图片下载失败」）。
         ===================================================================== */
      function agentIsXaiImage() {
        const b = String(agentCfg.imgBase || "").toLowerCase();
        const m = String(agentCfg.imgModel || "").toLowerCase();
        return /(^|[./])x\.ai([/:]|$)/.test(b) || m.startsWith("grok-imagine") || m.startsWith("grok-2-image");
      }

      // 工坊「尺寸」下拉的取值 -> xAI 的 aspect_ratio / resolution
      const XAI_SIZE_MAP = {
        "1024x1536": { aspect_ratio: "2:3", resolution: "1k" },
        "1024x1792": { aspect_ratio: "9:16", resolution: "1k" },
        "1080x1920": { aspect_ratio: "9:16", resolution: "2k" },
        "1024x1024": { aspect_ratio: "1:1", resolution: "1k" }
      };

      function agentBuildImageBody(prompt, sizeOverride) {
        const size = sizeOverride || agentCfg.imgSize;
        const body = { model: agentCfg.imgModel, prompt: String(prompt || ""), n: 1 };
        if (agentIsXaiImage()) {
          const m = XAI_SIZE_MAP[size] || { aspect_ratio: "9:16", resolution: "1k" };
          body.aspect_ratio = m.aspect_ratio;
          body.resolution = m.resolution;
          body.response_format = "b64_json";
        } else {
          body.size = size;
        }
        if (agentCfg.imgExtra) {
          let extra;
          try { extra = JSON.parse(agentCfg.imgExtra); }
          catch (e) { throw new Error("附加请求参数不是合法 JSON"); }
          Object.assign(body, extra);   // 附加参数可以覆盖上面任何字段
        }
        return body;
      }

      /** 把真实错误带进 toast，不用再翻日志 */
      function agentErrBrief(e) {
        const m = String((e && e.message) || e || "");
        return m.length > 96 ? m.slice(0, 96) + "…" : m;
      }
