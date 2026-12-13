
      /* =========================================================================
         合并版桥接：向外部流水线暴露最小 API（不改动原有逻辑）
         ========================================================================= */
      window.RadarBridge = {
        getState: () => state,
        getItems: () => state.items,
        getLlm: () => ({ baseUrl: state.llm.baseUrl, model: state.llm.model, apiKey: state.llm.apiKey }),
        hasLlm: () => Boolean(state.llm.baseUrl && state.llm.apiKey),
        /** 复用雷达的真·SSE 流式引擎 */
        streamChat: (messages, opts) => requestChatCompletionStream(state.llm, messages, opts),
        toast: showToast,
        escapeHtml,
        openLlmModal: () => {
          $("inpLlmBase").value = state.llm.baseUrl;
          $("inpLlmModel").value = state.llm.model;
          $("inpLlmKey").value = state.llm.apiKey;
          $("llmTestResult").classList.add("hidden");
          openModal("modalLlm");
        },
        refreshLlmStatus
      };
