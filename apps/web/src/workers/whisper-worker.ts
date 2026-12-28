/// <reference lib="webworker" />

import { env, pipeline, type Tensor } from "@huggingface/transformers";
import {
  DEFAULT_WHISPER_MODEL,
  WHISPER_MODELS,
  isWhisperModelKey,
  type WhisperModelKey,
} from "./whisper-models";
import { hesitationPrompt, wordsToPhrases, type SpeechPhrase } from "./speech-phrases";
import { ortWasmPathsFor, pickOnnxThreads } from "./whisper-threads";

const MODEL_HOST = "https://huggingface.co/";

env.allowLocalModels = false;
env.allowRemoteModels = true;
env.remoteHost = MODEL_HOST;
env.remotePathTemplate = "{model}/resolve/{revision}/";
env.useBrowserCache = true;
// transformers.js defaults to fetching the onnxruntime WASM from a CDN; use the one set the app ships instead (works offline).
if (env.backends.onnx.wasm) env.backends.onnx.wasm.wasmPaths = ortWasmPathsFor(self.location.href, import.meta.env.DEV);

let threadsConfigured = false;
/** Desktop-only multi-threaded ONNX wasm; the main thread tells us via `desktop`. */
function configureThreads(desktop: boolean): void {
  if (threadsConfigured) return;
  threadsConfigured = true;
  if (!desktop || !self.crossOriginIsolated) return;
  const onnxWasm = env.backends.onnx.wasm;
  if (onnxWasm) {
    onnxWasm.numThreads = pickOnnxThreads(true, navigator.hardwareConcurrency, true);
    onnxWasm.proxy = false;
  }
}

interface WhisperOutput {
  text: string;
  chunks?: Array<{
    text: string;
    timestamp: [number | null, number | null];
  }>;
}

interface WhisperModel {
  _retrieve_init_tokens(config: object): number[];
  _prepare_generation_config(config: object | null, kwargs: object): object;
  _extract_token_timestamps(outputs: { sequences: Tensor; cross_attentions?: Tensor[][] }, ...rest: unknown[]): Tensor;
}
interface WhisperPipeline {
  (audio: Float32Array, options: Record<string, unknown>): Promise<WhisperOutput | WhisperOutput[]>;
  model: WhisperModel;
  tokenizer: { encode(text: string, options?: object): number[]; model: { tokens_to_ids: Map<string, number> } };
}
const createPipeline = pipeline as unknown as (
  task: string,
  model: string,
  options: Record<string, unknown>,
) => Promise<WhisperPipeline>;
interface LoadedWhisperModel {
  readonly transcriber: WhisperPipeline;
  readonly backend: "webgpu" | "wasm";
}

const transcriberPromises = new Map<
  WhisperModelKey,
  Promise<LoadedWhisperModel>
>();

function post(requestId: string, payload: Record<string, unknown>): void {
  self.postMessage({ requestId, ...payload });
}

function progressCallback(requestId: string) {
  return (event: Record<string, unknown>) => {
    post(requestId, {
      type: "model-progress",
      status: event.status,
      file: event.file,
      progress: event.progress,
      loaded: event.loaded,
      total: event.total,
    });
  };
}

async function createWhisperModel(
  requestId: string,
  modelKey: WhisperModelKey,
): Promise<LoadedWhisperModel> {
  const modelId = WHISPER_MODELS[modelKey].id;
  const canUseWebGPU = modelKey === "accurate" && "gpu" in navigator;

  if (canUseWebGPU) {
    try {
      const transcriber = await createPipeline(
        "automatic-speech-recognition",
        modelId,
        {
          device: "webgpu",
          dtype: "q4",
          progress_callback: progressCallback(requestId),
        },
      );
      return { transcriber, backend: "webgpu" };
    } catch (error) {
      console.warn("[Whisper] WebGPU unavailable; falling back to WASM", error);
    }
  }

  const transcriber = await createPipeline(
    "automatic-speech-recognition",
    modelId,
    {
      device: "wasm",
      dtype: "q4",
      progress_callback: progressCallback(requestId),
    },
  );
  return { transcriber, backend: "wasm" };
}

/**
 * The model's words, each with its own time. With `hesitations` it is given a text that has "um" and "uh" in it as what
 * came before, or it would leave them out. That text is taken away again before the times are worked out.
 */
async function hearWords(transcriber: WhisperPipeline, audio: Float32Array, options: Record<string, unknown>, hesitations: boolean): Promise<WhisperOutput> {
  const { model, tokenizer } = transcriber, language = options.language as string | undefined;
  const prompt = hesitations ? hesitationPrompt(language) : undefined, before = tokenizer.model.tokens_to_ids.get("<|startofprev|>");
  const original = Object.getPrototypeOf(model)._extract_token_timestamps as WhisperModel["_extract_token_timestamps"];
  let start: number[] | undefined;
  if (prompt && before !== undefined) {
    const lead = [before, ...tokenizer.encode(prompt, { add_special_tokens: false })];
    start = [...lead, ...model._retrieve_init_tokens(model._prepare_generation_config(null, { language, task: "transcribe", return_timestamps: false }))];
    model._extract_token_timestamps = function (outputs, ...rest) {
      outputs.sequences = outputs.sequences.slice(null, [lead.length, outputs.sequences.dims[1]]);
      const [first, ...others] = outputs.cross_attentions ?? [];
      if (first) outputs.cross_attentions = [first.map((layer) => layer.slice(null, null, [lead.length, layer.dims[2]])), ...others];
      return original.call(this, outputs, ...rest);
    };
  }
  try {
    const output = await transcriber(audio, { ...options, return_timestamps: "word", ...(start ? { decoder_input_ids: start } : {}) });
    return Array.isArray(output) ? output[0] : output;
  } finally {
    model._extract_token_timestamps = original;
  }
}

function loadModel(
  requestId: string,
  modelKey: WhisperModelKey,
): Promise<LoadedWhisperModel> {
  let modelPromise = transcriberPromises.get(modelKey);
  if (!modelPromise) {
    modelPromise = createWhisperModel(requestId, modelKey);
    transcriberPromises.set(modelKey, modelPromise);
    modelPromise.catch(() => {
      transcriberPromises.delete(modelKey);
    });
  }
  return modelPromise;
}

self.onmessage = async (
  event: MessageEvent<{
    requestId: string;
    type: "load" | "transcribe";
    audio?: Float32Array;
    language?: string;
    model?: WhisperModelKey;
    desktop?: boolean;
    /** Also write down "um", "uh" and the like. */
    hesitations?: boolean;
  }>,
) => {
  const { requestId, type, audio, language } = event.data;
  configureThreads(event.data.desktop === true);
  const modelKey = isWhisperModelKey(event.data.model)
    ? event.data.model
    : DEFAULT_WHISPER_MODEL;
  try {
    const { transcriber, backend } = await loadModel(requestId, modelKey);
    if (type === "load") {
      post(requestId, { type: "ready", model: modelKey, backend });
      return;
    }
    if (!audio?.length) throw new Error("The selected clip has no decodable audio.");

    post(requestId, { type: "transcription-progress", progress: 0.05 });
    const options = { language, task: "transcribe", chunk_length_s: 30, stride_length_s: 5 };
    let text: string, chunks: SpeechPhrase[];
    try {
      const words = await hearWords(transcriber, audio, options, event.data.hesitations === true);
      text = words.text;
      chunks = wordsToPhrases(words.chunks ?? [], audio.length / 16_000);
    } catch (error) {
      // Captions still work with the times of whole phrases.
      console.warn("[Whisper] No times for single words", error);
      const output = await transcriber(audio, { ...options, return_timestamps: true });
      const result = Array.isArray(output) ? output[0] : output;
      text = result.text;
      chunks = result.chunks ?? [];
    }
    post(requestId, {
      type: "result",
      text,
      chunks,
      model: modelKey,
      backend,
    });
  } catch (error) {
    post(requestId, {
      type: "error",
      message: error instanceof Error ? error.message : "Local transcription failed.",
    });
  }
};

export {};
