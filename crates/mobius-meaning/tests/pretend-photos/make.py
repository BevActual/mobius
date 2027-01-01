"""Makes the pretend photo model the tests use: a photo's row is its mean color, and it knows a few words, each lying
the way of a color. Run from this folder, with the onnx package: python make.py"""
import json, numpy as np, onnx
from onnx import helper as h, numpy_helper as n, TensorProto as T
about = {'[UNK]': [0, 0, 0], 'red': [2, -1, -1], 'sunset': [2, -1, -1], 'green': [-1, 2, -1], 'garden': [-1, 2, -1], 'blue': [-1, -1, 2], 'sea': [-1, -1, 2]}
def save(name, nodes, given, out, inits=()):
    g = h.make_graph(nodes, 'pretend', [given], [h.make_tensor_value_info(out, T.FLOAT, ['batch_size', 3])], list(inits))
    onnx.save(h.make_model(g, opset_imports=[h.make_opsetid('', 13)], ir_version=8), f'onnx/{name}_model_quantized.onnx')
save('vision', [h.make_node('ReduceMean', ['pixel_values'], ['image_embeds'], axes=[2, 3], keepdims=0)], h.make_tensor_value_info('pixel_values', T.FLOAT, ['batch_size', 3, 224, 224]), 'image_embeds')
save('text', [h.make_node('Gather', ['rows', 'input_ids'], ['all'], axis=0), h.make_node('ReduceMean', ['all'], ['text_embeds'], axes=[1], keepdims=0)], h.make_tensor_value_info('input_ids', T.INT64, ['batch_size', 'sequence_length']), 'text_embeds', [n.from_array(np.array(list(about.values()), np.float32), 'rows')])
json.dump({'version': '1.0', 'truncation': None, 'padding': None, 'added_tokens': [], 'normalizer': {'type': 'Lowercase'}, 'pre_tokenizer': {'type': 'BertPreTokenizer'}, 'post_processor': None, 'decoder': None,
    'model': {'type': 'WordLevel', 'vocab': {w: i for i, w in enumerate(about)}, 'unk_token': '[UNK]'}}, open('tokenizer.json', 'w'))
