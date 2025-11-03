  (() => {
      const DEFAULTS = {
        region: null,
        key: null,
        defaultVoice: "ko-KR-SunHiNeural",
        outputFormat: "audio-24khz-48kbitrate-mono-mp3" // pick what Anki expects
      };

      const state = {
        region: DEFAULTS.region,
        key: DEFAULTS.key,
        defaultVoice: DEFAULTS.defaultVoice,
        outputFormat: DEFAULTS.outputFormat,
        cache: { voices: null, lastVoicesRegion: null }
      };

      function assertConfigured() {
        if (!state.region || !state.key) {
          throw new Error("Azure Speech not configured. Call AnkiTTS.setAzureConfig({ key, region }).");
        }
      }

      function setAzureConfig({ key, region, defaultVoice, outputFormat } = {}) {
        if (key) state.key = key.trim();
        if (region) state.region = region.trim();
        if (defaultVoice) state.defaultVoice = defaultVoice.trim();
        if (outputFormat) state.outputFormat = outputFormat.trim();
        // invalidate cached voices if region changed
        if (state.cache.lastVoicesRegion !== state.region) {
          state.cache.voices = null;
          state.cache.lastVoicesRegion = state.region;
        }
      }

      async function listVoices({ forceRefresh = false } = {}) {
        assertConfigured();
        if (state.cache.voices && !forceRefresh) return state.cache.voices;

        const url = `https://${state.region}.tts.speech.microsoft.com/cognitiveservices/voices/list`;
        const res = await fetch(url, {
          method: "GET",
          headers: {
            "Ocp-Apim-Subscription-Key": state.key
          }
        });
        if (!res.ok) {
          const body = await res.text().catch(() => "");
          throw new Error(`Voices list failed: ${res.status} ${res.statusText} ${body}`);
        }
        const data = await res.json();
        state.cache.voices = data;
        return data;
      }

      function buildSSML({ text, voice, lang, rate, pitch, style, styleDegree } = {}) {
        const v = voice || state.defaultVoice;
        // Optional prosody/style. Keep it simple for maximum compatibility.
        // Example: rate="-10%" pitch="+0st"
        const openProsody = (rate || pitch) ? `<prosody${rate ? ` rate="${rate}"` : ""}${pitch ? ` pitch="${pitch}"` : ""}>` : "";
        const closeProsody = (rate || pitch) ? `</prosody>` : "";
        const openStyle = style ? `<mstts:express-as style="${style}"${styleDegree ? ` styledegree="${styleDegree}"` : ""}>` : "";
        const closeStyle = style ? `</mstts:express-as>` : "";
        const xmlLang = lang || (v && v.includes("-") ? v.split("-").slice(0,2).join("-") : "en-US");

        return `
    <speak version="1.0" xml:lang="${xmlLang}" xmlns="http://www.w3.org/2001/10/synthesis"
           xmlns:mstts="https://www.w3.org/2001/mstts">
      <voice name="${v}">
        ${openStyle}${openProsody}${escapeXml(text || "")}${closeProsody}${closeStyle}
      </voice>
    </speak>`.trim();
      }

      async function synthesize({ text, ssml, voice, format } = {}) {
        assertConfigured();
        const body = ssml || buildSSML({ text, voice });
        const url = `https://${state.region}.tts.speech.microsoft.com/cognitiveservices/v1`;
        const outputFormat = format || state.outputFormat;

        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Ocp-Apim-Subscription-Key": state.key,
            "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": outputFormat,
            "User-Agent": "anki-tts-azure"
          },
          body
        });
        if (!res.ok) {
          const errBody = await res.text().catch(() => "");
          throw new Error(`Synthesis failed: ${res.status} ${res.statusText} ${errBody}`);
        }
        // Return ArrayBuffer so caller decides how to play/store
        return await res.arrayBuffer();
      }

      function escapeXml(s) {
        return s.replace(/[<>&'"]/g, c =>
          ({ "<":"&lt;","&": "&amp;",">":"&gt;","'":"&apos;",'"':"&quot;" }[c])
        );
      }

      // Optional: quick play helper (browser contexts)
      async function playArrayBuffer(ab, mime = "audio/mpeg") {
        const blob = new Blob([ab], { type: mime });
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.play();
        audio.addEventListener("ended", () => URL.revokeObjectURL(url), { once: true });
        return audio;
      }

      // Expose global
      window.AnkiTTS = {
        setAzureConfig,
        listVoices,
        buildSSML,
        synthesize,
        playArrayBuffer
      };
    })();
  