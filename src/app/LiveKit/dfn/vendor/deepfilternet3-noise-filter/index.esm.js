class AssetLoader {
    constructor(config = {}) {
        this.cdnUrl = config.cdnUrl ?? 'https://cdn.mezon.ai/AI/models/datas/noise_suppression/deepfilternet3';
    }
    getCdnUrl(relativePath) {
        return `${this.cdnUrl}/${relativePath}`;
    }
    getAssetUrls() {
        return {
            wasm: this.getCdnUrl('v2/pkg/df_bg.wasm'),
            model: this.getCdnUrl('v2/models/DeepFilterNet3_onnx.tar.gz')
        };
    }
    async fetchAsset(url) {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`Failed to fetch asset: ${response.statusText}`);
        }
        return response.arrayBuffer();
    }
}
let defaultLoader = null;
function getAssetLoader(config) {
    if (!defaultLoader || config) {
        defaultLoader = new AssetLoader(config);
    }
    return defaultLoader;
}

/**
 * df_create() expects the raw gzipped `.tar.gz` model bytes (it inflates internally).
 * Some static hosts (e.g. the Angular dev server) serve the `.tar.gz` with
 * `Content-Encoding: gzip`, so the browser transparently inflates it and `fetch()`
 * yields a bare `.tar`. Feeding that to df_create makes its gzip decoder panic
 * ("RuntimeError: unreachable"). If the fetched bytes are not gzip-framed (magic 1f 8b),
 * re-gzip them so df_create always receives a valid `.tar.gz`, independent of how the
 * host serves the asset.
 */
async function ensureGzippedModel(buffer) {
    const head = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
    if (head.length >= 2 && head[0] === 0x1f && head[1] === 0x8b) {
        return buffer; // already gzip-framed
    }
    if (typeof CompressionStream === 'undefined') {
        return buffer; // can't re-gzip; pass through (host likely serves it raw anyway)
    }
    const gz = new Response(new Blob([buffer]).stream().pipeThrough(new CompressionStream('gzip')));
    return gz.arrayBuffer();
}

/**
 * Creates a worklet module URL from inline code string
 * This approach works with all bundlers without special configuration
 */
// Contexts that already have the processor registered. Re-adding the module to the same
// AudioContext throws "deepfilter-audio-processor is already registered" inside the worklet
// (harmless — the first registration is used — but noisy). StarLabs fix D, 2026-11-15.
const workletLoaded = new WeakSet();
async function createWorkletModule(audioContext, workletCode) {
    if (workletLoaded.has(audioContext)) return;
    const blob = new Blob([workletCode], { type: 'application/javascript' });
    const blobUrl = URL.createObjectURL(blob);
    try {
        await audioContext.audioWorklet.addModule(blobUrl);
    } finally {
        URL.revokeObjectURL(blobUrl);
    }
    workletLoaded.add(audioContext);
}

const WorkletMessageTypes = {
    SET_SUPPRESSION_LEVEL: 'SET_SUPPRESSION_LEVEL',
    SET_BYPASS: 'SET_BYPASS',
    SET_POST_FILTER_BETA: 'SET_POST_FILTER_BETA',
    SET_GATE_ENABLED: 'SET_GATE_ENABLED',
    SET_GATE_THRESHOLD: 'SET_GATE_THRESHOLD',
    SET_LEVELER_ENABLED: 'SET_LEVELER_ENABLED',
    SET_TAIL_FADE_ENABLED: 'SET_TAIL_FADE_ENABLED',
    SET_LEVELER_FOLLOW: 'SET_LEVELER_FOLLOW'
};

var workletCode = "(function () {\n    'use strict';\n\n    let wasm;\n\n    const heap = new Array(128).fill(undefined);\n\n    heap.push(undefined, null, true, false);\n\n    function getObject(idx) { return heap[idx]; }\n\n    let heap_next = heap.length;\n\n    function dropObject(idx) {\n        if (idx < 132) return;\n        heap[idx] = heap_next;\n        heap_next = idx;\n    }\n\n    function takeObject(idx) {\n        const ret = getObject(idx);\n        dropObject(idx);\n        return ret;\n    }\n\n    const cachedTextDecoder = (typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { ignoreBOM: true, fatal: true }) : { decode: () => { throw Error('TextDecoder not available') } } );\n\n    if (typeof TextDecoder !== 'undefined') { cachedTextDecoder.decode(); }\n    let cachedUint8Memory0 = null;\n\n    function getUint8Memory0() {\n        if (cachedUint8Memory0 === null || cachedUint8Memory0.byteLength === 0) {\n            cachedUint8Memory0 = new Uint8Array(wasm.memory.buffer);\n        }\n        return cachedUint8Memory0;\n    }\n\n    function getStringFromWasm0(ptr, len) {\n        ptr = ptr >>> 0;\n        return cachedTextDecoder.decode(getUint8Memory0().subarray(ptr, ptr + len));\n    }\n\n    function addHeapObject(obj) {\n        if (heap_next === heap.length) heap.push(heap.length + 1);\n        const idx = heap_next;\n        heap_next = heap[idx];\n\n        heap[idx] = obj;\n        return idx;\n    }\n    /**\n    * Set DeepFilterNet attenuation limit.\n    *\n    * Args:\n    *     - lim_db: New attenuation limit in dB.\n    * @param {number} st\n    * @param {number} lim_db\n    */\n    function df_set_atten_lim(st, lim_db) {\n        wasm.df_set_atten_lim(st, lim_db);\n    }\n\n    /**\n    * Set DeepFilterNet post filter beta. A beta of 0 disables the post filter.\n    *\n    * Args:\n    *     - beta: Post filter attenuation. Suitable range between 0.05 and 0;\n    * @param {number} st\n    * @param {number} beta\n    */\n    function df_set_post_filter_beta(st, beta) {\n        wasm.df_set_post_filter_beta(st, beta);\n    }\n\n    /**\n    * Get DeepFilterNet frame size in samples.\n    * @param {number} st\n    * @returns {number}\n    */\n    function df_get_frame_length(st) {\n        const ret = wasm.df_get_frame_length(st);\n        return ret >>> 0;\n    }\n\n    let WASM_VECTOR_LEN = 0;\n\n    function passArray8ToWasm0(arg, malloc) {\n        const ptr = malloc(arg.length * 1, 1) >>> 0;\n        getUint8Memory0().set(arg, ptr / 1);\n        WASM_VECTOR_LEN = arg.length;\n        return ptr;\n    }\n    /**\n    * Create a DeepFilterNet Model\n    *\n    * Args:\n    *     - path: File path to a DeepFilterNet tar.gz onnx model\n    *     - atten_lim: Attenuation limit in dB.\n    *\n    * Returns:\n    *     - DF state doing the full processing: stft, DNN noise reduction, istft.\n    * @param {Uint8Array} model_bytes\n    * @param {number} atten_lim\n    * @returns {number}\n    */\n    function df_create(model_bytes, atten_lim) {\n        const ptr0 = passArray8ToWasm0(model_bytes, wasm.__wbindgen_malloc);\n        const len0 = WASM_VECTOR_LEN;\n        const ret = wasm.df_create(ptr0, len0, atten_lim);\n        return ret >>> 0;\n    }\n\n    let cachedFloat32Memory0 = null;\n\n    function getFloat32Memory0() {\n        if (cachedFloat32Memory0 === null || cachedFloat32Memory0.byteLength === 0) {\n            cachedFloat32Memory0 = new Float32Array(wasm.memory.buffer);\n        }\n        return cachedFloat32Memory0;\n    }\n\n    function passArrayF32ToWasm0(arg, malloc) {\n        const ptr = malloc(arg.length * 4, 4) >>> 0;\n        getFloat32Memory0().set(arg, ptr / 4);\n        WASM_VECTOR_LEN = arg.length;\n        return ptr;\n    }\n    /**\n    * Processes a chunk of samples.\n    *\n    * Args:\n    *     - df_state: Created via df_create()\n    *     - input: Input buffer of length df_get_frame_length()\n    *     - output: Output buffer of length df_get_frame_length()\n    *\n    * Returns:\n    *     - Local SNR of the current frame.\n    * @param {number} st\n    * @param {Float32Array} input\n    * @returns {Float32Array}\n    */\n    function df_process_frame(st, input) {\n        const ptr0 = passArrayF32ToWasm0(input, wasm.__wbindgen_malloc);\n        const len0 = WASM_VECTOR_LEN;\n        const ret = wasm.df_process_frame(st, ptr0, len0);\n        return takeObject(ret);\n    }\n\n    function handleError(f, args) {\n        try {\n            return f.apply(this, args);\n        } catch (e) {\n            wasm.__wbindgen_exn_store(addHeapObject(e));\n        }\n    }\n\n    (typeof FinalizationRegistry === 'undefined')\n        ? { }\n        : new FinalizationRegistry(ptr => wasm.__wbg_dfstate_free(ptr >>> 0));\n\n    function __wbg_get_imports() {\n        const imports = {};\n        imports.wbg = {};\n        imports.wbg.__wbindgen_object_drop_ref = function(arg0) {\n            takeObject(arg0);\n        };\n        imports.wbg.__wbg_crypto_566d7465cdbb6b7a = function(arg0) {\n            const ret = getObject(arg0).crypto;\n            return addHeapObject(ret);\n        };\n        imports.wbg.__wbindgen_is_object = function(arg0) {\n            const val = getObject(arg0);\n            const ret = typeof(val) === 'object' && val !== null;\n            return ret;\n        };\n        imports.wbg.__wbg_process_dc09a8c7d59982f6 = function(arg0) {\n            const ret = getObject(arg0).process;\n            return addHeapObject(ret);\n        };\n        imports.wbg.__wbg_versions_d98c6400c6ca2bd8 = function(arg0) {\n            const ret = getObject(arg0).versions;\n            return addHeapObject(ret);\n        };\n        imports.wbg.__wbg_node_caaf83d002149bd5 = function(arg0) {\n            const ret = getObject(arg0).node;\n            return addHeapObject(ret);\n        };\n        imports.wbg.__wbindgen_is_string = function(arg0) {\n            const ret = typeof(getObject(arg0)) === 'string';\n            return ret;\n        };\n        imports.wbg.__wbg_require_94a9da52636aacbf = function() { return handleError(function () {\n            const ret = module.require;\n            return addHeapObject(ret);\n        }, arguments) };\n        imports.wbg.__wbindgen_is_function = function(arg0) {\n            const ret = typeof(getObject(arg0)) === 'function';\n            return ret;\n        };\n        imports.wbg.__wbindgen_string_new = function(arg0, arg1) {\n            const ret = getStringFromWasm0(arg0, arg1);\n            return addHeapObject(ret);\n        };\n        imports.wbg.__wbg_msCrypto_0b84745e9245cdf6 = function(arg0) {\n            const ret = getObject(arg0).msCrypto;\n            return addHeapObject(ret);\n        };\n        imports.wbg.__wbg_randomFillSync_290977693942bf03 = function() { return handleError(function (arg0, arg1) {\n            getObject(arg0).randomFillSync(takeObject(arg1));\n        }, arguments) };\n        imports.wbg.__wbg_getRandomValues_260cc23a41afad9a = function() { return handleError(function (arg0, arg1) {\n            getObject(arg0).getRandomValues(getObject(arg1));\n        }, arguments) };\n        imports.wbg.__wbg_newnoargs_e258087cd0daa0ea = function(arg0, arg1) {\n            const ret = new Function(getStringFromWasm0(arg0, arg1));\n            return addHeapObject(ret);\n        };\n        imports.wbg.__wbg_new_63b92bc8671ed464 = function(arg0) {\n            const ret = new Uint8Array(getObject(arg0));\n            return addHeapObject(ret);\n        };\n        imports.wbg.__wbg_new_9efabd6b6d2ce46d = function(arg0) {\n            const ret = new Float32Array(getObject(arg0));\n            return addHeapObject(ret);\n        };\n        imports.wbg.__wbg_buffer_12d079cc21e14bdb = function(arg0) {\n            const ret = getObject(arg0).buffer;\n            return addHeapObject(ret);\n        };\n        imports.wbg.__wbg_newwithbyteoffsetandlength_aa4a17c33a06e5cb = function(arg0, arg1, arg2) {\n            const ret = new Uint8Array(getObject(arg0), arg1 >>> 0, arg2 >>> 0);\n            return addHeapObject(ret);\n        };\n        imports.wbg.__wbg_newwithlength_e9b4878cebadb3d3 = function(arg0) {\n            const ret = new Uint8Array(arg0 >>> 0);\n            return addHeapObject(ret);\n        };\n        imports.wbg.__wbg_set_a47bac70306a19a7 = function(arg0, arg1, arg2) {\n            getObject(arg0).set(getObject(arg1), arg2 >>> 0);\n        };\n        imports.wbg.__wbg_subarray_a1f73cd4b5b42fe1 = function(arg0, arg1, arg2) {\n            const ret = getObject(arg0).subarray(arg1 >>> 0, arg2 >>> 0);\n            return addHeapObject(ret);\n        };\n        imports.wbg.__wbg_newwithbyteoffsetandlength_4a659d079a1650e0 = function(arg0, arg1, arg2) {\n            const ret = new Float32Array(getObject(arg0), arg1 >>> 0, arg2 >>> 0);\n            return addHeapObject(ret);\n        };\n        imports.wbg.__wbg_self_ce0dbfc45cf2f5be = function() { return handleError(function () {\n            const ret = self.self;\n            return addHeapObject(ret);\n        }, arguments) };\n        imports.wbg.__wbg_window_c6fb939a7f436783 = function() { return handleError(function () {\n            const ret = window.window;\n            return addHeapObject(ret);\n        }, arguments) };\n        imports.wbg.__wbg_globalThis_d1e6af4856ba331b = function() { return handleError(function () {\n            const ret = globalThis.globalThis;\n            return addHeapObject(ret);\n        }, arguments) };\n        imports.wbg.__wbg_global_207b558942527489 = function() { return handleError(function () {\n            const ret = global.global;\n            return addHeapObject(ret);\n        }, arguments) };\n        imports.wbg.__wbindgen_is_undefined = function(arg0) {\n            const ret = getObject(arg0) === undefined;\n            return ret;\n        };\n        imports.wbg.__wbg_call_27c0f87801dedf93 = function() { return handleError(function (arg0, arg1) {\n            const ret = getObject(arg0).call(getObject(arg1));\n            return addHeapObject(ret);\n        }, arguments) };\n        imports.wbg.__wbindgen_object_clone_ref = function(arg0) {\n            const ret = getObject(arg0);\n            return addHeapObject(ret);\n        };\n        imports.wbg.__wbg_call_b3ca7c6051f9bec1 = function() { return handleError(function (arg0, arg1, arg2) {\n            const ret = getObject(arg0).call(getObject(arg1), getObject(arg2));\n            return addHeapObject(ret);\n        }, arguments) };\n        imports.wbg.__wbindgen_memory = function() {\n            const ret = wasm.memory;\n            return addHeapObject(ret);\n        };\n        imports.wbg.__wbindgen_throw = function(arg0, arg1) {\n            throw new Error(getStringFromWasm0(arg0, arg1));\n        };\n\n        return imports;\n    }\n\n    function __wbg_finalize_init(instance, module) {\n        wasm = instance.exports;\n        cachedFloat32Memory0 = null;\n        cachedUint8Memory0 = null;\n\n\n        return wasm;\n    }\n\n    function initSync(module) {\n        if (wasm !== undefined) return wasm;\n\n        const imports = __wbg_get_imports();\n\n        if (!(module instanceof WebAssembly.Module)) {\n            module = new WebAssembly.Module(module);\n        }\n\n        const instance = new WebAssembly.Instance(module, imports);\n\n        return __wbg_finalize_init(instance);\n    }\n\n    const WorkletMessageTypes = {\n        SET_SUPPRESSION_LEVEL: 'SET_SUPPRESSION_LEVEL',\n        SET_BYPASS: 'SET_BYPASS',\n        SET_POST_FILTER_BETA: 'SET_POST_FILTER_BETA',\n        SET_GATE_ENABLED: 'SET_GATE_ENABLED',\n        SET_GATE_THRESHOLD: 'SET_GATE_THRESHOLD',\n        SET_LEVELER_ENABLED: 'SET_LEVELER_ENABLED',\n        SET_TAIL_FADE_ENABLED: 'SET_TAIL_FADE_ENABLED',\n        SET_LEVELER_FOLLOW: 'SET_LEVELER_FOLLOW'\n    };\n\n    class DeepFilterAudioProcessor extends AudioWorkletProcessor {\n        constructor(options) {\n            super();\n            this.dfModel = null;\n            this.inputWritePos = 0;\n            this.inputReadPos = 0;\n            this.outputWritePos = 0;\n            this.outputReadPos = 0;\n            this.bypass = false;\n            this.isInitialized = false;\n            this.tempFrame = null;\n            // --- telemetry: detect real-time under-runs (worklet starved, e.g. by CPU contention) ---\n            this._calls = 0;\n            this._underruns = 0;\n            this._framesOut = 0;\n            this._started = false;\n            // --- post-DFN level gate: suppress background speech / \"ish\" residual in the primary\n            //     speaker's silences and inter-word gaps (DFN keeps competing speech; a level gate\n            //     removes whatever is below the primary's voice level when they are not talking). ---\n            this.gateEnabled = false;\n            this.gateThreshLin = 0.0056; // -45 dBFS\n            this.gateEnv = 0; // peak-follower envelope of the cleaned signal\n            this.gateGain = 1; // smoothed gate gain\n            this.gateHold = 0; // samples remaining in hold window\n            this.gateEnvDecay = 0.99792; // ~10 ms peak release  (recomputed from sampleRate)\n            this.gateAttack = 0.99479; // ~4 ms open (fast, preserves word onsets)\n            this.gateRelease = 0.99965; // ~60 ms close (fast enough to bite inter-word gaps)\n            this.gateHoldSamples = 1920; // ~40 ms\n            this.gateFloor = 0.0025; // -52 dB residual when fully closed\n            this.bufferSize = 8192;\n            this.inputBuffer = new Float32Array(this.bufferSize);\n            this.outputBuffer = new Float32Array(this.bufferSize);\n            // Gate time-constants from the real graph sample rate (sampleRate is a worklet global).\n            const sr = sampleRate || 48000;\n            this.gateEnvDecay = Math.exp(-1 / (0.010 * sr));\n            this.gateAttack = Math.exp(-1 / (0.004 * sr));\n            this.gateRelease = Math.exp(-1 / (0.060 * sr));\n            this.gateHoldSamples = Math.floor(0.040 * sr);\n            // --- post-DFN voice leveller (automatic gain, like WebRTC AGC2 / Zoom / Meet):\n            //     measures loudness ONLY while the person speaks (10 ms blocks above a tracked\n            //     noise floor), moves the gain slowly (3 dB/s up, 6 dB/s down; 12 dB/s for the\n            //     first 1.5 s of speech) toward a steady speech level (~-20 dBFS RMS), between -6 and +12 dB.\n            //     In silence the gain is held, so background noise is never pumped up. ---\n            this.levEnabled = false;\n            this.levBlock = Math.max(1, Math.floor(0.010 * sr));\n            this.levCount = 0;\n            this.levAcc = 0;\n            this.levNoiseDb = null;   // set from the first block (background before anyone speaks)\n            this.levSpeechPow = 0;\n            this.levHaveSpeech = false;\n            this.levSpeechMs = 0;\n            this.levGainDb = 0;\n            this.levGainLin = 1;\n            this.levStep = 0;\n            this.levTargetDb = -18;   // on the speaker-level estimate (tracks peaks) → ~-20…-22 dBFS RMS out\n            this.levMaxDb = 12;\n            this.levMinDb = -6;\n            // instant peak guard after the leveller (no overshoot past -1 dBFS; 50 ms recovery)\n            this.levPeakGain = 1;\n            this.levPeakCeil = 0.891;   // -1 dBFS\n            this.levPeakRel = Math.exp(-1 / (0.050 * sr));\n            // Step-back follow (2026-11-28): when the main voice has been gone 1.5 s but a steady,\n            // quieter voice is still there (the speaker stepped back / turned away), the speaker\n            // level follows it down 8 dB/s and may then fall fast for 3 s of speech, so the leveller\n            // re-locks in a few seconds instead of staying stuck.\n            // \"Voice\" counts down to -65 dBFS (was -50), and in a quiet room the boost may reach\n            // +24 dB (never lifting the room's own noise above -50 dBFS).\n            this.levFollow = true;\n            this.levSinceMainMs = 0;\n            this.levRelockMs = 0;   // after a step-back: the speaker level may fall fast for 3 s of speech\n            this.levFloorDb = -65;\n            this.levMaxCapDb = 24;\n            // Room-echo fade (2026-11-28): a soft downward expander keyed to the speaker's own level.\n            // When the sound drops more than 14 dB below the speaker's voice (they stopped talking,\n            // the room is still ringing), it fades it down 1:3, by at most 24 dB. Opens in ~2 ms,\n            // closes over ~50 ms. Offline (2026-11-28): bare-room late ringing -38 -> -50 dB, speech\n            // cut-outs in a loud mixed room 1.0% -> 1.8% (old 80 dB + gate: 10.8%).\n            this.tailEnabled = false;\n            this.tailEnv = 0;\n            this.tailGain = 1;\n            this.tailEnvAtt = Math.exp(-1 / (0.005 * sr));\n            this.tailEnvRel = Math.exp(-1 / (0.030 * sr));\n            this.tailOpen = Math.exp(-1 / (0.002 * sr));\n            this.tailClose = Math.exp(-1 / (0.050 * sr));\n            this.tailThrPow = Math.pow(10, -14 / 10);\n            this.tailRangeLin = Math.pow(10, -24 / 20);\n            this.tailExp = 1.0;   // (R-1)/2 on the power ratio: 1.0 = 1:3\n            try {\n                // Initialize WASM from pre-compiled module\n                initSync(options.processorOptions.wasmModule);\n                const modelBytes = new Uint8Array(options.processorOptions.modelBytes);\n                const handle = df_create(modelBytes, options.processorOptions.suppressionLevel ?? 50);\n                const frameLength = df_get_frame_length(handle);\n                this.dfModel = { handle, frameLength };\n                this.bufferSize = frameLength * 4;\n                this.inputBuffer = new Float32Array(this.bufferSize);\n                this.outputBuffer = new Float32Array(this.bufferSize);\n                // Pre-allocate temp frame buffer for processing\n                this.tempFrame = new Float32Array(frameLength);\n                this.isInitialized = true;\n                this.port.onmessage = (event) => {\n                    this.handleMessage(event.data);\n                };\n            }\n            catch (error) {\n                console.error('Failed to initialize DeepFilter in AudioWorklet:', error);\n                this.isInitialized = false;\n            }\n        }\n        handleMessage(data) {\n            switch (data.type) {\n                case WorkletMessageTypes.SET_SUPPRESSION_LEVEL:\n                    if (this.dfModel && typeof data.value === 'number') {\n                        const level = Math.max(0, Math.min(100, Math.floor(data.value)));\n                        df_set_atten_lim(this.dfModel.handle, level);\n                    }\n                    break;\n                case WorkletMessageTypes.SET_BYPASS:\n                    this.bypass = Boolean(data.value);\n                    break;\n                case WorkletMessageTypes.SET_POST_FILTER_BETA:\n                    if (this.dfModel && typeof data.value === 'number') {\n                        df_set_post_filter_beta(this.dfModel.handle, data.value);\n                    }\n                    break;\n                case WorkletMessageTypes.SET_GATE_ENABLED:\n                    this.gateEnabled = Boolean(data.value);\n                    if (!this.gateEnabled) {\n                        this.gateGain = 1;\n                        this.gateEnv = 0;\n                        this.gateHold = 0;\n                    }\n                    break;\n                case WorkletMessageTypes.SET_LEVELER_ENABLED:\n                    this.levEnabled = Boolean(data.value);\n                    if (!this.levEnabled) {\n                        this.levGainDb = 0;\n                        this.levGainLin = 1;\n                        this.levStep = 0;\n                    }\n                    break;\n                case WorkletMessageTypes.SET_LEVELER_FOLLOW:\n                    this.levFollow = Boolean(data.value);\n                    this.levRelockMs = 0;\n                    break;\n                case WorkletMessageTypes.SET_TAIL_FADE_ENABLED:\n                    this.tailEnabled = Boolean(data.value);\n                    if (!this.tailEnabled) {\n                        this.tailGain = 1;\n                        this.tailEnv = 0;\n                    }\n                    break;\n                case WorkletMessageTypes.SET_GATE_THRESHOLD:\n                    if (typeof data.value === 'number' && isFinite(data.value)) {\n                        // value is dBFS; clamp to a sane gate range then convert to linear.\n                        const db = Math.max(-70, Math.min(-15, data.value));\n                        this.gateThreshLin = Math.pow(10, db / 20);\n                    }\n                    break;\n            }\n        }\n        /** One 10 ms block of the voice leveller: voice detection, level estimate, gain move. */\n        levUpdate() {\n            const p = this.levAcc / this.levCount;\n            this.levAcc = 0;\n            this.levCount = 0;\n            const bdb = 10 * Math.log10(p + 1e-12);\n            // Digital silence (DFN start-up, muted mic): no information — hold everything.\n            if (bdb < -90) {\n                this.levStep = 0;\n                return;\n            }\n            // noise floor: starts at the first block, drops at once to a quieter block, creeps up\n            // 1 dB/s (3 dB/s while no speaker level is known yet, to learn the room quickly)\n            if (this.levNoiseDb === null || bdb < this.levNoiseDb) this.levNoiseDb = bdb;\n            else this.levNoiseDb += this.levHaveSpeech ? 0.01 : 0.03;\n            // Speech = above the noise floor AND (once known) within 12 dB of the speaker's own\n            // level — so quieter background voices left by DFN never steer the gain.\n            // Speech = above the noise floor, not too faint, and (once known) within 10 dB of the\n            // speaker's own level — so quieter background voices left by DFN never steer the gain.\n            const speakerDb = this.levHaveSpeech ? 10 * Math.log10(this.levSpeechPow + 1e-12) : -200;\n            const floorDb = this.levFollow ? this.levFloorDb : -50;\n            const voiceLike = bdb > floorDb && bdb > this.levNoiseDb + 9;\n            const speech = voiceLike && bdb > speakerDb - 10;\n            this.levSinceMainMs = speech ? 0 : this.levSinceMainMs + 10;\n            if (!speech && voiceLike && this.levFollow && this.levHaveSpeech && this.levSinceMainMs > 1500) {\n                // main voice gone 1.5 s, a steady quieter voice remains: the speaker moved away.\n                this.levSpeechPow = Math.max(p, this.levSpeechPow * 0.981748);   // -8 dB/s\n                this.levRelockMs = 3000;\n            }\n            if (speech) {\n                this.levSpeechMs += 10;\n                // Speaker level: rises fast (0.25 s), falls slowly (2 s) — it locks onto the loudest\n                // steady voice, i.e. the person at the mic, not the chatter behind them.\n                if (!this.levHaveSpeech) {\n                    this.levSpeechPow = p;\n                    this.levHaveSpeech = true;\n                }\n                else {\n                    const fall = this.levRelockMs > 0 ? 0.3 : 2.0;\n                    if (this.levRelockMs > 0) this.levRelockMs -= 10;\n                    const a = Math.exp(-0.010 / (p > this.levSpeechPow ? 0.25 : fall));\n                    this.levSpeechPow = a * this.levSpeechPow + (1 - a) * p;\n                }\n                const level = 10 * Math.log10(this.levSpeechPow + 1e-12);\n                const settling = this.levSpeechMs < 3000;\n                // Until 3 s of speech has been heard, boost at most +6 dB (may still be chatter).\n                const cap = this.levFollow\n                    ? Math.max(this.levMaxDb, Math.min(this.levMaxCapDb, -50 - this.levNoiseDb))\n                    : this.levMaxDb;\n                const maxDb = settling ? Math.min(6, cap) : cap;\n                const want = Math.max(this.levMinDb, Math.min(maxDb, this.levTargetDb - level));\n                const gap = want - this.levGainDb;\n                // dB/s; with follow on, a big gap moves faster (6 up after a step-back, 24 down\n                // when the speaker comes back close — so they are not blasted for seconds)\n                const rate = gap > 0\n                    ? (settling ? 6 : (this.levFollow && gap > 6 ? 6 : 3))\n                    : (settling ? 12 : (this.levFollow && gap < -6 ? 24 : 6));\n                const step = rate * 0.010;\n                this.levGainDb += Math.max(-step, Math.min(step, want - this.levGainDb));\n            }\n            // ramp the linear gain smoothly across the next block (no zipper noise)\n            const target = Math.pow(10, this.levGainDb / 20);\n            this.levStep = (target - this.levGainLin) / this.levBlock;\n        }\n        getInputAvailable() {\n            return (this.inputWritePos - this.inputReadPos + this.bufferSize) % this.bufferSize;\n        }\n        getOutputAvailable() {\n            return (this.outputWritePos - this.outputReadPos + this.bufferSize) % this.bufferSize;\n        }\n        process(inputList, outputList) {\n            const sourceLimit = Math.min(inputList.length, outputList.length);\n            const input = inputList[0]?.[0];\n            if (!input) {\n                return true;\n            }\n            // Passthrough mode - copy input to all output channels\n            if (!this.isInitialized || !this.dfModel || this.bypass || !this.tempFrame) {\n                for (let inputNum = 0; inputNum < sourceLimit; inputNum++) {\n                    const output = outputList[inputNum];\n                    const channelCount = output.length;\n                    for (let channelNum = 0; channelNum < channelCount; channelNum++) {\n                        output[channelNum].set(input);\n                    }\n                }\n                return true;\n            }\n            // Write input to ring buffer\n            for (let i = 0; i < input.length; i++) {\n                this.inputBuffer[this.inputWritePos] = input[i];\n                this.inputWritePos = (this.inputWritePos + 1) % this.bufferSize;\n            }\n            const frameLength = this.dfModel.frameLength;\n            while (this.getInputAvailable() >= frameLength) {\n                // Extract frame from ring buffer\n                for (let i = 0; i < frameLength; i++) {\n                    this.tempFrame[i] = this.inputBuffer[this.inputReadPos];\n                    this.inputReadPos = (this.inputReadPos + 1) % this.bufferSize;\n                }\n                const processed = df_process_frame(this.dfModel.handle, this.tempFrame);\n                // Write to output ring buffer (applying the level gate per-sample if enabled)\n                for (let i = 0; i < processed.length; i++) {\n                    let s = processed[i];\n                    if (this.gateEnabled) {\n                        const a = s < 0 ? -s : s;\n                        // peak follower: instant attack, exponential release\n                        this.gateEnv = a > this.gateEnv ? a : a + (this.gateEnv - a) * this.gateEnvDecay;\n                        if (this.gateEnv >= this.gateThreshLin) {\n                            this.gateHold = this.gateHoldSamples;\n                        }\n                        else if (this.gateHold > 0) {\n                            this.gateHold--;\n                        }\n                        const open = this.gateEnv >= this.gateThreshLin || this.gateHold > 0;\n                        const target = open ? 1 : this.gateFloor;\n                        const coef = target > this.gateGain ? this.gateAttack : this.gateRelease;\n                        this.gateGain = target + (this.gateGain - target) * coef;\n                        s = s * this.gateGain;\n                    }\n                    if (this.levEnabled) {\n                        this.levAcc += s * s;\n                        if (++this.levCount >= this.levBlock) this.levUpdate();\n                        if (this.tailEnabled && this.levHaveSpeech) {\n                            const q = s * s;\n                            this.tailEnv = q + (this.tailEnv - q) * (q > this.tailEnv ? this.tailEnvAtt : this.tailEnvRel);\n                            const thr = this.levSpeechPow * this.tailThrPow;\n                            let tg = 1;\n                            if (this.tailEnv < thr) {\n                                tg = Math.pow(this.tailEnv / thr, this.tailExp);   // 1:R expander below the threshold\n                                if (tg < this.tailRangeLin) tg = this.tailRangeLin;\n                            }\n                            this.tailGain = tg + (this.tailGain - tg) * (tg > this.tailGain ? this.tailOpen : this.tailClose);\n                            s = s * this.tailGain;\n                        }\n                        this.levGainLin += this.levStep;\n                        s = s * this.levGainLin;\n                        const pa = s < 0 ? -s : s;\n                        const pg = pa > this.levPeakCeil ? this.levPeakCeil / pa : 1;\n                        this.levPeakGain = pg < this.levPeakGain ? pg : 1 + (this.levPeakGain - 1) * this.levPeakRel;\n                        s = s * this.levPeakGain;\n                    }\n                    this.outputBuffer[this.outputWritePos] = s;\n                    this.outputWritePos = (this.outputWritePos + 1) % this.bufferSize;\n                }\n            }\n            const outputAvailable = this.getOutputAvailable();\n            if (outputAvailable >= 128) {\n                for (let inputNum = 0; inputNum < sourceLimit; inputNum++) {\n                    const output = outputList[inputNum];\n                    const channelCount = output.length;\n                    for (let channelNum = 0; channelNum < channelCount; channelNum++) {\n                        const outputChannel = output[channelNum];\n                        let readPos = this.outputReadPos;\n                        for (let i = 0; i < 128; i++) {\n                            outputChannel[i] = this.outputBuffer[readPos];\n                            readPos = (readPos + 1) % this.bufferSize;\n                        }\n                    }\n                }\n                this.outputReadPos = (this.outputReadPos + 128) % this.bufferSize;\n                this._started = true;\n                this._framesOut++;\n            }\n            else if (this._started) {\n                // We have started producing but no full 128-sample block was ready: a real-time\n                // under-run (the worklet missed its deadline) -> audible glitch / weakened output.\n                this._underruns++;\n            }\n            this._calls++;\n            if (this._calls % 48 === 0) {\n                this.port.postMessage({ type: 'STATS', calls: this._calls, underruns: this._underruns, framesOut: this._framesOut });\n            }\n            return true;\n        }\n    }\n    registerProcessor('deepfilter-audio-processor', DeepFilterAudioProcessor);\n\n})();\n";

class DeepFilterNet3Core {
    constructor(config = {}) {
        this.assets = null;
        this.workletNode = null;
        this.isInitialized = false;
        this.bypassEnabled = false;
        this.lastStats = null;
        this.config = {
            sampleRate: config.sampleRate ?? 48000,
            noiseReductionLevel: config.noiseReductionLevel ?? 50,
            assetConfig: config.assetConfig
        };
        this.assetLoader = getAssetLoader(config.assetConfig);
    }
    async initialize() {
        if (this.isInitialized)
            return;
        // Fetch and compile WASM on main thread
        const assetUrls = this.assetLoader.getAssetUrls();
        const [wasmBytes, modelBytes] = await Promise.all([
            this.assetLoader.fetchAsset(assetUrls.wasm),
            this.assetLoader.fetchAsset(assetUrls.model)
        ]);
        // Compile WASM module
        const wasmModule = await WebAssembly.compile(wasmBytes);
        // Guard against hosts that transparently inflate the .tar.gz (Content-Encoding: gzip).
        const gzippedModel = await ensureGzippedModel(modelBytes);
        this.assets = { wasmModule, modelBytes: gzippedModel };
        this.isInitialized = true;
    }
    async createAudioWorkletNode(audioContext) {
        this.ensureInitialized();
        if (!this.assets) {
            throw new Error('Assets not loaded');
        }
        await createWorkletModule(audioContext, workletCode);
        this.workletNode = new AudioWorkletNode(audioContext, 'deepfilter-audio-processor', {
            processorOptions: {
                wasmModule: this.assets.wasmModule,
                modelBytes: this.assets.modelBytes,
                suppressionLevel: this.config.noiseReductionLevel
            }
        });
        this.workletNode.port.onmessage = (e) => {
            if (e.data && e.data.type === 'STATS')
                this.lastStats = e.data;
        };
        return this.workletNode;
    }
    setSuppressionLevel(level) {
        if (!this.workletNode || typeof level !== 'number' || isNaN(level))
            return;
        const clampedLevel = Math.max(0, Math.min(100, Math.floor(level)));
        this.workletNode.port.postMessage({
            type: WorkletMessageTypes.SET_SUPPRESSION_LEVEL,
            value: clampedLevel
        });
    }
    setPostFilterBeta(beta) {
        if (!this.workletNode || typeof beta !== 'number' || isNaN(beta))
            return;
        const b = Math.max(0, Math.min(1, beta));
        this.workletNode.port.postMessage({
            type: WorkletMessageTypes.SET_POST_FILTER_BETA,
            value: b
        });
    }
    setGateEnabled(enabled) {
        if (!this.workletNode)
            return;
        this.workletNode.port.postMessage({
            type: WorkletMessageTypes.SET_GATE_ENABLED,
            value: enabled
        });
    }
    setGateThreshold(db) {
        if (!this.workletNode || typeof db !== 'number' || isNaN(db))
            return;
        this.workletNode.port.postMessage({
            type: WorkletMessageTypes.SET_GATE_THRESHOLD,
            value: db
        });
    }
    setLevelerEnabled(enabled) {
        if (!this.workletNode)
            return;
        this.workletNode.port.postMessage({
            type: WorkletMessageTypes.SET_LEVELER_ENABLED,
            value: enabled
        });
    }
    setTailFadeEnabled(enabled) {
        if (!this.workletNode)
            return;
        this.workletNode.port.postMessage({
            type: WorkletMessageTypes.SET_TAIL_FADE_ENABLED,
            value: enabled
        });
    }
    setLevelerFollow(enabled) {
        if (!this.workletNode)
            return;
        this.workletNode.port.postMessage({
            type: WorkletMessageTypes.SET_LEVELER_FOLLOW,
            value: enabled
        });
    }
    destroy() {
        if (!this.isInitialized)
            return;
        if (this.workletNode) {
            this.workletNode.disconnect();
            this.workletNode = null;
        }
        this.assets = null;
        this.isInitialized = false;
    }
    isReady() {
        return this.isInitialized && this.workletNode !== null;
    }
    setNoiseSuppressionEnabled(enabled) {
        if (!this.workletNode)
            return;
        this.bypassEnabled = !enabled;
        this.workletNode.port.postMessage({
            type: WorkletMessageTypes.SET_BYPASS,
            value: !enabled
        });
    }
    isNoiseSuppressionEnabled() {
        return !this.bypassEnabled;
    }
    ensureInitialized() {
        if (!this.isInitialized) {
            throw new Error('Processor not initialized. Call initialize() first.');
        }
    }
}

class DeepFilterNoiseFilterProcessor {
    constructor(options = {}) {
        this.name = 'deepfilternet3-noise-filter';
        this.audioContext = null;
        this.ownsContext = true;
        this.sourceNode = null;
        this.workletNode = null;
        this.destination = null;
        // Post-DFN voice normalization: makeup gain (compensates the model's ~6 dB attenuation)
        // followed by a brick-wall limiter so the boosted signal never clips.
        this.makeupGain = null;
        this.limiter = null;
        this.makeupValue = 1.2;
        // Post-DFN level gate (removes background speech / "ish" in the speaker's silences & gaps).
        this.gateEnabled = false;
        this.gateThresholdDb = -45;
        // Post-DFN voice leveller (automatic gain toward a steady speech level).
        this.levelerEnabled = false;
        // Room-echo fade after the leveller (needs the leveller on).
        this.tailFadeEnabled = false;
        // Leveller re-locks when the speaker steps back (on by default in the worklet).
        this.levelerFollow = true;
        this.enabled = true;
        this.init = async (opts) => {
            const track = opts.track ?? opts.mediaStreamTrack;
            if (!track) {
                throw new Error('DeepFilterNoiseFilterProcessor.init: missing MediaStreamTrack');
            }
            this.originalTrack = track;
            // Reuse the host's AudioContext (e.g. the one LiveKit hands us) when it already runs at
            // the model's 48 kHz. This keeps the whole capture->process->publish path in ONE clock
            // domain; spawning a private AudioContext adds a second clock that drifts against the mic
            // and the encoder, producing periodic resample slips ("level drops every few seconds").
            // Falls back to a private 48 kHz context if the host's rate differs (no regression).
            if (opts.audioContext && opts.audioContext.sampleRate === 48000) {
                this.audioContext = opts.audioContext;
                this.ownsContext = false;
            }
            // eslint-disable-next-line no-console
            console.info('[DFN] init: host AudioContext rate=' + (opts.audioContext ? opts.audioContext.sampleRate : 'none') + ', reusing it=' + !this.ownsContext);
            await this.ensureGraph();
        };
        this.restart = async (opts) => {
            const track = opts.track ?? opts.mediaStreamTrack;
            if (track) {
                this.originalTrack = track;
            }
            await this.ensureGraph();
        };
        this.setEnabled = async (enable) => {
            this.enabled = enable;
            this.processor.setNoiseSuppressionEnabled(enable);
            // Only apply makeup gain while DFN is active (when bypassed the signal is already full-level).
            if (this.makeupGain)
                this.makeupGain.gain.value = enable ? this.makeupValue : 1.0;
            return this.enabled;
        };
        this.suspend = async () => {
            if (this.audioContext && this.audioContext.state === 'running') {
                await this.audioContext.suspend();
            }
        };
        this.resume = async () => {
            if (this.audioContext && this.audioContext.state === 'suspended') {
                await this.audioContext.resume();
            }
        };
        this.destroy = async () => {
            await this.teardownGraph();
            this.processor.destroy();
        };
        const cfg = {
            sampleRate: options.sampleRate ?? 48000,
            noiseReductionLevel: options.noiseReductionLevel ?? 80,
            assetConfig: options.assetConfig
        };
        this.enabled = options.enabled ?? true;
        this.makeupValue = options.makeupGain ?? 1.2;
        this.gateEnabled = options.gateEnabled ?? false;
        this.gateThresholdDb = options.gateThresholdDb ?? -45;
        this.levelerEnabled = options.levelerEnabled ?? false;
        this.tailFadeEnabled = options.tailFadeEnabled ?? false;
        this.levelerFollow = options.levelerFollow ?? true;
        this.processor = new DeepFilterNet3Core(cfg);
    }
    static isSupported() {
        return typeof AudioContext !== 'undefined' && typeof WebAssembly !== 'undefined';
    }
    setSuppressionLevel(level) {
        this.processor.setSuppressionLevel(level);
    }
    /** Post-DFN makeup gain (voice normalization). 1.0 = none; ~1.9 ≈ +5.6 dB to undo DFN attenuation. */
    setMakeupGain(gain) {
        this.makeupValue = Math.max(1, Math.min(4, gain));
        if (this.makeupGain && this.enabled)
            this.makeupGain.gain.value = this.makeupValue;
    }
    setPostFilterBeta(beta) {
        this.processor.setPostFilterBeta(beta);
    }
    /** Enable/disable the post-DFN level gate (suppresses background voices in the speaker's gaps). */
    setGateEnabled(enabled) {
        this.gateEnabled = enabled;
        this.processor.setGateEnabled(enabled);
    }
    /** Gate open threshold in dBFS (e.g. -45). Higher = more aggressive (gates more). */
    setGateThreshold(db) {
        this.gateThresholdDb = Math.max(-70, Math.min(-15, db));
        this.processor.setGateThreshold(this.gateThresholdDb);
    }
    /** Post-DFN voice leveller: steady speech loudness (replaces a fixed makeup gain). */
    setLevelerEnabled(enabled) {
        this.levelerEnabled = enabled;
        this.processor.setLevelerEnabled(enabled);
    }
    /** Room-echo fade: softly lowers the room ringing after the speaker stops (leveller must be on). */
    setTailFadeEnabled(enabled) {
        this.tailFadeEnabled = enabled;
        this.processor.setTailFadeEnabled(enabled);
    }
    /** Leveller step-back follow: re-lock on a speaker who moved away from the mic. */
    setLevelerFollow(enabled) {
        this.levelerFollow = enabled;
        this.processor.setLevelerFollow(enabled);
    }
    isEnabled() {
        return this.enabled;
    }
    isNoiseSuppressionEnabled() {
        return this.processor.isNoiseSuppressionEnabled();
    }
    async ensureGraph() {
        if (!this.originalTrack) {
            throw new Error('No source track');
        }
        if (!this.audioContext) {
            this.audioContext = new AudioContext({ sampleRate: 48000 });
            this.ownsContext = true;
        }
        if (this.audioContext.state !== 'running') {
            try {
                await this.audioContext.resume();
            }
            catch {
                // Ignore resume errors
            }
        }
        await this.processor.initialize();
        if (!this.workletNode) {
            const node = await this.processor.createAudioWorkletNode(this.audioContext);
            this.workletNode = node;
        }
        if (!this.destination) {
            this.destination = this.audioContext.createMediaStreamDestination();
            this.processedTrack = this.destination.stream.getAudioTracks()[0];
        }
        if (!this.makeupGain) {
            this.makeupGain = this.audioContext.createGain();
            this.makeupGain.gain.value = this.enabled ? this.makeupValue : 1.0;
            this.limiter = this.audioContext.createDynamicsCompressor();
            this.limiter.threshold.value = -1;
            this.limiter.knee.value = 0;
            this.limiter.ratio.value = 20;
            this.limiter.attack.value = 0.003;
            this.limiter.release.value = 0.1;
        }
        if (this.sourceNode) {
            this.sourceNode.disconnect();
        }
        this.sourceNode = this.audioContext.createMediaStreamSource(new MediaStream([this.originalTrack]));
        // mic -> DFN worklet -> makeup gain -> limiter -> published track
        this.sourceNode.connect(this.workletNode);
        this.workletNode.connect(this.makeupGain).connect(this.limiter).connect(this.destination);
        await this.setEnabled(this.enabled);
        // (Re)apply gate settings whenever the graph is built/restarted.
        this.processor.setGateThreshold(this.gateThresholdDb);
        this.processor.setGateEnabled(this.gateEnabled);
        this.processor.setLevelerEnabled(this.levelerEnabled);
        this.processor.setTailFadeEnabled(this.tailFadeEnabled);
        this.processor.setLevelerFollow(this.levelerFollow);
    }
    async teardownGraph() {
        try {
            if (this.workletNode) {
                this.workletNode.disconnect();
                this.workletNode = null;
            }
            if (this.sourceNode) {
                this.sourceNode.disconnect();
                this.sourceNode = null;
            }
            if (this.makeupGain) {
                this.makeupGain.disconnect();
                this.makeupGain = null;
            }
            if (this.limiter) {
                this.limiter.disconnect();
                this.limiter = null;
            }
            if (this.destination) {
                this.destination.disconnect();
                this.destination = null;
            }
            if (this.audioContext) {
                // Only close a context we created — never close the host's (LiveKit's) context.
                if (this.ownsContext) {
                    void this.audioContext.close();
                }
                this.audioContext = null;
            }
        }
        catch {
            // Ignore disconnect errors
        }
    }
}
function DeepFilterNoiseFilter(options) {
    return new DeepFilterNoiseFilterProcessor(options);
}

export { AssetLoader, DeepFilterNet3Core, DeepFilterNoiseFilter, DeepFilterNoiseFilterProcessor, getAssetLoader };
