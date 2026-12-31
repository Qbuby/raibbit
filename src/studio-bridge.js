
      /* =====================================================================
         合并版桥接：把文案工坊的 4P 脚本灌进 9:16 轮播（不改动原有逻辑）
         ===================================================================== */
      /* 右侧面板每重排一次就广播一声「当前是第几幕」。带上这一幕的 id：整套分幕被换掉时（比如从文案工坊
         重新灌入 4P）序号没变但幕变了。代码动画面板（shell-anim.js）靠它重新预填参数；
         它只重画自己的区域，不会反过来触发重排 */
      {
        const __renderSlideInspector = renderActiveSlideInspector;
        renderActiveSlideInspector = function () {
          const r = __renderSlideInspector.apply(this, arguments);
          const cur = state.slides[state.activeSlideIdx] || state.slides[0];
          document.dispatchEvent(new CustomEvent("studio:slide", { detail: { idx: state.activeSlideIdx, slideId: cur ? cur.id : null } }));
          return r;
        };
      }

      window.StudioBridge = {
        getState: () => state,
        getTimeline,
        toast: showToast,
        sync: () => { try { syncAllUI(); renderFrame(); } catch (e) { console.warn(e); } },
        /** 只重绘画布，不重排右侧面板（逐字输入时用） */
        redraw: () => { try { renderFrame(); } catch (e) { console.warn(e); } },
        /** 去掉文案里的富文本标记（[红] [圈] …），取纯文字 */
        stripMarkup: (text) => stripAllMarkup(text),
        /** 把播放头挪到某一幕开头再偏移一点：刚换完素材时让这一幕立刻显示在舞台上 */
        showSlide(idx, offset = 0.6) {
          const rg = getTimeline().ranges[idx];
          if (rg && !state.isRecording) seekTo(rg.start + offset);
        },
        /** 让各幕视频的播放位置对齐当前播放头（不挪播放头）。刚挂上、还没对过时间的视频用 */
        resyncVideos: () => syncSlideVideos(state.currentTime, state.isPlaying),

        /** 封面生成助手（供外壳的封面卡片调用） */
        coverCfg: () => ({ base: agentCfg.imgBase, key: agentCfg.imgKey, model: agentCfg.imgModel, size: agentCfg.imgSize, isXai: agentIsXaiImage() }),
        generateCoverWithRef: (prompt, refDataUrl) => cvGenerateWithRef(prompt, refDataUrl),
        applyCoverImage: (src) => cvApplyGeneratedImage(src),
        topicPrompt: () => { const t = $("taAgentTopic") ? $("taAgentTopic").value.trim() : ""; return t ? `竖版 9:16 短视频封面海报，主题：${t}。深蓝科技感背景，金色 DNA 双螺旋与分子结构光效，构图居中留白，画面中不要任何文字与字母，高细节，电影级光影。` : ""; },
        generateCoverPlain: (prompt) => agentGenerateCover(prompt),

        /** 开源配乐：把选中的同源音频交给工坊音频引擎（file 模式） */
        setFileBgm(sel) {
          if (audioEngine && typeof audioEngine.setFileBgm === "function") return audioEngine.setFileBgm(sel);
          return Promise.resolve(false);
        },
        getFileBgm: () => (audioEngine && audioEngine.currentFileBgm) || null,

        /** 切换右侧标签（审核台等由外壳注入的标签也走这里） */
        activateTab: (name) => {
          const b = document.querySelector(`.tab-btn[data-tab="${name}"]`);
          if (b) b.click();
        },

        /** 直接触发工坊原生的导出流程（进度条、取消按钮都在舞台下方）；导出前先过视频权益闸 */
        exportVideo: (fmt) => {
          const run = () => startExportVideo(fmt || null);
          if (window.__raibbitGuardExport) return window.__raibbitGuardExport(run);
          return run();
        },

        /** 触发生图封面；内部会先 agentReadUI() 读取面板上的最新配置 */
        generateCover: async (prompt) => {
          const r = await agentGenerateCover(prompt);
          // AI 封面也入资产库，否则刷新就没了
          if (state.coverDataUrl && !state.coverAssetId) {
            try {
              const blob = await (await fetch(state.coverDataUrl)).blob();
              const file = new File([blob], "AI生成封面.png", { type: blob.type || "image/png" });
              __assetHook("cover", file);
            } catch (e) { console.warn("[assets] AI 封面入库失败", e); }
          }
          return r;
        },
        loadCoverFile: (file) => loadCoverFile(file),
        readAgentCfg: () => ({
          imgBase: agentCfg.imgBase, imgKey: agentCfg.imgKey,
          imgModel: agentCfg.imgModel, imgSize: agentCfg.imgSize,
          imgExtra: agentCfg.imgExtra
        }),

        /**
         * 把一个 File 交给工坊原始的加载函数（不重新入库）。
         * 资产恢复、素材库「应用」都走这里。
         */
        loadAssetFile(type, file, ctx = {}) {
          if (type === "master") return __loadMasterFile(file);
          if (type === "cover") return __loadCoverFile(file);
          if (type === "slide") return __attachSlideFile(file, ctx.idx != null ? ctx.idx : state.activeSlideIdx, !!ctx.autoSeek);
          if (type === "sticker") return __addStickerFromFile(file);
          if (type === "voice") return __loadVoiceFile(file);
          return false;
        },

        /** 恢复分幕的远程片源（原版 loadProjectJson 不会重建它们） */
        restoreSlideMedia(idx, info) {
          const sl = state.slides[idx];
          if (!sl) return Promise.resolve(false);
          if (info && info.mediaType === "remote-video") {
            if (OPEN_CLIPS[info.presetKey]) return loadCelebrityPresetClip(sl, info.presetKey);
            const clip = state.customClips.find((c) => c.key === info.presetKey);
            if (clip) return applyCustomClipToSlide(sl, clip);
          }
          return Promise.resolve(false);
        },

        /**
         * 生成工程 payload（不触发下载）。
         * 在原版 saveProjectJson 的字段之上补三样：资产引用、分幕媒体身份、去 base64。
         */
        saveProjectPayload() {
          const payload = saveProjectJson(true);
          if (!payload) return null;
          payload.assets = {
            master: (state.masterMode === "custom" && state.customMasterImg) ? (state.masterAssetId || null) : null,
            cover: (state.coverEnabled && state.coverImg) ? (state.coverAssetId || null) : null,
            voice: state.hasVoice ? (state.voiceAssetId || null) : null,
            slides: state.slides.map((s) => s.assetId || null),
            stickers: state.stickers.map((s) => s.assetId || null)
          };
          // 原版没存媒体身份，远程片源因此无法恢复
          payload.slides.forEach((s, i) => {
            const sl = state.slides[i];
            if (!sl) return;
            s.mediaType = sl.mediaType;
            s.srcName = sl.srcName;
            s.clipStart = sl.clipStart;
            // 代码动画的生成记录（模板 + 参数）：载入工程后还能接着改参数重新生成。
            // 这一幕已经换了别的素材时记录作废，不再存
            const r = sl.raea;
            if (r && sl.mediaType === "video" && sl.srcName === r.assetName) s.raea = r;
          });
          // 配乐（开源曲库）：资产引用 + 署名，随工程保存
          const bgm = (audioEngine && audioEngine.currentFileBgm) || null;
          if (bgm) payload.music = { assetId: bgm.assetId, name: bgm.name, attribution: bgm.attribution, license: bgm.license };
          // 资产已在库里，别把 base64 再塞进工程文件
          if (payload.assets.master) payload.customMasterDataUrl = "";
          if (payload.assets.cover) payload.coverDataUrl = "";
          payload.stickers.forEach((s, i) => { if (payload.assets.stickers[i]) s.dataUrl = ""; });
          return payload;
        },

        loadProjectJson: (file) => loadProjectJson(file),

        /**
         * 把 4P 脚本灌成 N 幕轮播。
         * payload = { headline1, headline2, meta, ps:[{hook, body, visual}] }
         * body 里的 [圈]…[/圈] / [红线]…[/红线] 会被原有富文本引擎直接渲染成手绘圈注与红下划线；
         * 钩子作为首行 [红]…[/红] 写入 copy，审核台按这个约定再拆回来编辑。
         */
        applyFourP(payload) {
          const p = payload || {};
          const ps = (Array.isArray(p.ps) ? p.ps : []).filter((x) => x && (String(x.body || "").trim() || String(x.hook || "").trim()));
          if (!ps.length) return { ok: false, msg: "没有可灌入的 P 内容" };

          // 释放旧素材占用的解码资源
          state.slides.forEach((sl) => {
            if (sl.videoEl) disposeVideoEl(sl.videoEl);
            if (sl.remoteVideoEl) disposeVideoEl(sl.remoteVideoEl);
          });

          const keys = ["longevity-10k", "dna-script-card", "hardware-vs-code", "eternal-paradox"];
          const baseId = Date.now();
          state.slides = ps.map((x, i) => {
            const body = String(x.body || "").trim();
            const hook = String(x.hook || "").replace(/\s+/g, " ").trim();
            const plainLen = Array.from(stripAllMarkup(body)).length;
            // 停留时长对齐参考片节奏：4 幕 × ~3.1s + 封面 1.8s ≈ 14s（参考片 13.7s）。
            // 参考片里每页约 2.2–2.5s，靠深色面板的大数字和红圈注传达核心信息，正文是给暂停的人看的；
            // 这里留到 ~3.1s，比参考片略慢一点，换来正文勉强能扫完。
            const dur = Number(clamp(1.2 + plainLen / 45, 2.6, 4.6).toFixed(1));
            return {
              id: baseId + i,
              name: `P${i + 1} ${hook ? hook.slice(0, 16) : "本幕文案"}`,
              mediaType: "builtin",
              presetKey: keys[i % keys.length],
              imgEl: null, videoEl: null, remoteVideoEl: null,
              clipStart: 0, srcName: "",
              dur,
              fit: "cover", mediaZoom: 1.0, mediaPosX: 50, mediaPosY: 50,
              kenBurns: true, unmuted: false,
              caption: String(x.visual || "").trim() || `图 ${i + 1}. 示意图，非真实数据`,
              copy: (hook ? `[红]${hook}[/红]\n` : "") + (body || "（本 P 暂无正文）"),
              videoGainNode: null, videoConnected: false
            };
          });

          state.activeSlideIdx = 0;
          state.copyMode = "per-slide";      // 每幕独立文案
          state.captionMode = "follow";      // 图注跟随每幕
          state.lastFocusedTextId = "taSlideCopy";
          state.layoutStyle = "classic-title";
          state.coverEnabled = false;        // 旧封面属于上一个选题，先关掉
          // 流水线出片必须干净：清掉上一个工程遗留的贴纸（否则兔子贴纸会压在卡片中间、造成重复与错位）
          try { state.stickers = []; } catch (e) {}

          if (p.headline1 != null) state.headline1 = String(p.headline1);
          if (p.headline2 != null) state.headline2 = String(p.headline2);
          // 三行大字：第三行由调用方给（文案工坊把「钩子 / 信源 / 设问」拆开传进来），没给才清空
          state.headline3 = p.headline3 != null ? String(p.headline3) : "";
          if (p.meta != null) {
            state.meta = String(p.meta);
            state.fixedCaption = String(p.meta);
            state.dualMeta = String(p.meta);
          }

          syncAllUI();
          const tm = getTimeline();
          seekTo(tm.ranges[0] ? tm.ranges[0].start + 0.6 : 0);
          renderFrame();
          return { ok: true, count: state.slides.length, total: tm.total };
        },

        /** 审核台用：把某一幕的钩子/正文写回 copy（保持 [红]钩子[/红] + 正文的约定） */
        setSlideCopy(idx, hook, body) {
          const sl = state.slides[idx];
          if (!sl) return false;
          const h = String(hook || "").replace(/\s+/g, " ").trim();
          sl.copy = (h ? `[红]${h}[/红]\n` : "") + String(body || "");
          if (h) sl.name = `P${idx + 1} ${h.slice(0, 16)}`;
          renderFrame();
          return true;
        },

        /** 审核台用：增删一幕（保持与 4P 的 1–4 幕上限一致） */
        removeSlide(idx) {
          if (state.slides.length <= 1 || !state.slides[idx]) return false;
          const rem = state.slides.splice(idx, 1)[0];
          if (rem.videoEl) disposeVideoEl(rem.videoEl);
          if (rem.remoteVideoEl) disposeVideoEl(rem.remoteVideoEl);
          state.activeSlideIdx = Math.max(0, Math.min(state.activeSlideIdx, state.slides.length - 1));
          syncAllUI();
          renderFrame();
          return true;
        },
        addSlide(hook, body, visual) {
          if (state.slides.length >= 4) return false;
          const n = state.slides.length;
          const keys = ["longevity-10k", "dna-script-card", "hardware-vs-code", "eternal-paradox"];
          const h = String(hook || "").replace(/\s+/g, " ").trim();
          state.slides.push({
            id: Date.now(),
            name: `P${n + 1} ${h ? h.slice(0, 16) : "新增一幕"}`,
            mediaType: "builtin",
            presetKey: keys[n % keys.length],
            imgEl: null, videoEl: null, remoteVideoEl: null,
            clipStart: 0, srcName: "",
            dur: 3.2,
            fit: "cover", mediaZoom: 1.0, mediaPosX: 50, mediaPosY: 50,
            kenBurns: true, unmuted: false,
            caption: String(visual || "").trim() || `图 ${n + 1}. 示意图，非真实数据`,
            copy: (h ? `[红]${h}[/红]\n` : "") + String(body || "（本 P 暂无正文）"),
            videoGainNode: null, videoConnected: false
          });
          state.activeSlideIdx = state.slides.length - 1;
          syncAllUI();
          renderFrame();
          return true;
        }
      };
