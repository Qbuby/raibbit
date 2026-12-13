        
        /* ---- 开源配乐文件模式：同源 m4a → MediaElementSource → bgmGain ----
           上方 state.bgmStyle = "file" 时，合成 piano/strings 让位给文件。
           节点只建一次；切歌只换 audio.src，不重建节点（同一 MediaElement 只能建一次 source）。 */
        fileBgmEl: null,
        fileBgmNode: null,
        currentFileBgm: null,

        setFileBgm(sel) {
          this.currentFileBgm = sel || null;
          if (!sel) {
            if (this.fileBgmEl) { try { this.fileBgmEl.pause(); } catch (e) {} }
            return Promise.resolve(false);
          }
          let el = this.fileBgmEl;
          if (!el) {
            el = document.createElement("audio");
            el.id = "raibbitBgmAudio";
            el.preload = "auto";
            el.loop = true;
            el.crossOrigin = "anonymous";
            el.style.display = "none";
            document.body.appendChild(el);
            this.fileBgmEl = el;
          }
          if (el.getAttribute("src") !== sel.url) el.setAttribute("src", sel.url);
          return this.init().then(() => {
            if (!this.ctx || this.fileBgmNode) return true;
            try {
              this.fileBgmNode = this.ctx.createMediaElementSource(el);
              this.fileBgmNode.connect(this.bgmGain);
            } catch (e) { console.warn("[music] MediaElementSource 失败", e); return false; }
            return true;
          });
        },

