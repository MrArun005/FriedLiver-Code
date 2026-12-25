#include "csherpa.h"
#include <dlfcn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// As declared in sherpa-onnx v2.0.4, sherpa-onnx/c-api/c-api.h (its comments left out): the order and types must match.
typedef struct { const char *encoder; const char *decoder; const char *joiner; } Transducer;
typedef struct { const char *encoder; const char *decoder; } Paraformer;
typedef struct { const char *model; } OneModel;
typedef struct {
  Transducer transducer;
  Paraformer paraformer;
  OneModel zipformer2_ctc;
  const char *tokens;
  int32_t num_threads;
  const char *provider;
  int32_t debug;
  const char *model_type;
  const char *modeling_unit;
  const char *bpe_vocab;
  const char *tokens_buf;
  int32_t tokens_buf_size;
  OneModel nemo_ctc;
  OneModel t_one_ctc;
  OneModel kaldi;
} OnlineModel;
typedef struct { int32_t sample_rate; int32_t feature_dim; } Features;
typedef struct {
  Features feat_config;
  OnlineModel model_config;
  int32_t max_active_paths;
  int32_t num_trailing_blanks;
  float keywords_score;
  float keywords_threshold;
  const char *keywords_file;
  const char *keywords_buf;
  int32_t keywords_buf_size;
} SpotterConfig;
typedef struct {
  const char *keyword;
  const char *tokens;
  const char *const *tokens_arr;
  int32_t count;
  float *timestamps;
  float start_time;
  const char *json;
} SpotterResult;

struct cs_spotter {
  const void *spotter;
  void (*destroy)(const void *);
  const void *(*stream)(const void *);
  void (*free_stream)(const void *);
  void (*accept)(const void *, int32_t, const float *, int32_t);
  int32_t (*ready)(const void *, const void *);
  void (*decode)(const void *, const void *);
  void (*reset)(const void *, const void *);
  const SpotterResult *(*result)(const void *, const void *);
  void (*free_result)(const SpotterResult *);
};

cs_spotter *cs_open(const char *runtime, const char *library, const char *encoder, const char *decoder, const char *joiner,
                    const char *tokens, const char *keywords, float score, float threshold, char *error) {
  // The runtime first: the library asks for it by name.
  void *lib = dlopen(runtime, RTLD_NOW | RTLD_GLOBAL) ? dlopen(library, RTLD_NOW | RTLD_LOCAL) : NULL;
  if (!lib) {
    const char *why = dlerror();
    snprintf(error, 256, "%s", why ? why : "the library did not open");
    return NULL;
  }
  cs_spotter *s = calloc(1, sizeof *s);
  const void *(*create)(const SpotterConfig *) = (const void *(*)(const SpotterConfig *))dlsym(lib, "SherpaOnnxCreateKeywordSpotter");
  *(void **)&s->destroy = dlsym(lib, "SherpaOnnxDestroyKeywordSpotter");
  *(void **)&s->stream = dlsym(lib, "SherpaOnnxCreateKeywordStream");
  *(void **)&s->free_stream = dlsym(lib, "SherpaOnnxDestroyOnlineStream");
  *(void **)&s->accept = dlsym(lib, "SherpaOnnxOnlineStreamAcceptWaveform");
  *(void **)&s->ready = dlsym(lib, "SherpaOnnxIsKeywordStreamReady");
  *(void **)&s->decode = dlsym(lib, "SherpaOnnxDecodeKeywordStream");
  *(void **)&s->reset = dlsym(lib, "SherpaOnnxResetKeywordStream");
  *(void **)&s->result = dlsym(lib, "SherpaOnnxGetKeywordResult");
  *(void **)&s->free_result = dlsym(lib, "SherpaOnnxDestroyKeywordResult");
  if (!create || !s->destroy || !s->stream || !s->free_stream || !s->accept || !s->ready || !s->decode || !s->reset || !s->result || !s->free_result) {
    snprintf(error, 256, "this sherpa-onnx has no keyword spotter");
    free(s);
    return NULL;
  }
  SpotterConfig c;
  memset(&c, 0, sizeof c);
  c.feat_config.sample_rate = 16000;
  c.feat_config.feature_dim = 80;
  c.model_config.transducer.encoder = encoder;
  c.model_config.transducer.decoder = decoder;
  c.model_config.transducer.joiner = joiner;
  c.model_config.tokens = tokens;
  c.model_config.num_threads = 1;
  c.model_config.provider = "cpu";
  c.max_active_paths = 4;
  c.num_trailing_blanks = 1;
  c.keywords_score = score;
  c.keywords_threshold = threshold;
  c.keywords_file = keywords;
  s->spotter = create(&c);
  if (!s->spotter) {
    snprintf(error, 256, "the model for the stop words did not open");
    free(s);
    return NULL;
  }
  return s;
}

void cs_close(cs_spotter *s) {
  if (!s) return;
  s->destroy(s->spotter);
  free(s);
}

const void *cs_stream(cs_spotter *s) { return s->stream(s->spotter); }
void cs_stream_free(cs_spotter *s, const void *stream) { s->free_stream(stream); }
void cs_accept(cs_spotter *s, const void *stream, const float *samples, int32_t count) { s->accept(stream, 16000, samples, count); }

int32_t cs_next(cs_spotter *s, const void *stream, char *phrase, int32_t size, float *first, float *last) {
  while (s->ready(s->spotter, stream)) {
    s->decode(s->spotter, stream);
    const SpotterResult *r = s->result(s->spotter, stream);
    int32_t found = r && r->keyword && r->keyword[0] && r->count > 0;
    if (found) {
      snprintf(phrase, (size_t)size, "%s", r->keyword);
      *first = r->timestamps[0];
      *last = r->timestamps[r->count - 1];
    }
    if (r) s->free_result(r);
    if (found) {
      s->reset(s->spotter, stream);
      return 1;
    }
  }
  return 0;
}
