      /* =====================================================================
         合并版补丁：素材入口统一「先入库再加载」
         - 工坊原有的 10 处 input/dropzone 事件不用动，包装函数名即可全部接上
         - 原始函数以 __ 前缀保留，供资产恢复（StudioBridge.loadAssetFile）使用，
           避免「从资产库恢复」时又入一次库
         ===================================================================== */
      const __assetHook = (type, file, ctx) => {
        try {
          if (window.RaibbitAssets && typeof window.RaibbitAssets.onStudioFile === "function") {
            window.RaibbitAssets.onStudioFile(type, file, ctx || {});
          }
        } catch (e) { console.warn("[assets]", e); }
      };

      const __loadMasterFile = loadMasterFile;
      loadMasterFile = function (file) { __assetHook("master", file); return __loadMasterFile(file); };

      const __loadCoverFile = loadCoverFile;
      loadCoverFile = function (file) { __assetHook("cover", file); return __loadCoverFile(file); };

      const __attachSlideFile = attachSlideFile;
      attachSlideFile = function (file, targetIdx, autoSeek) {
        __assetHook("slide", file, { idx: targetIdx });
        return __attachSlideFile(file, targetIdx, autoSeek);
      };

      const __addStickerFromFile = addStickerFromFile;
      addStickerFromFile = function (file) { __assetHook("sticker", file); return __addStickerFromFile(file); };

      const __loadVoiceFile = loadVoiceFile;
      loadVoiceFile = function (file) { __assetHook("voice", file); return __loadVoiceFile(file); };
