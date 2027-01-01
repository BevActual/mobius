"""Makes the pretend model the tests read words with: it knows a handful of words, each lying the way of what it is about,
and nothing else. Run from this folder, with the onnx package: python make.py"""
import json, numpy as np, onnx
from onnx import helper as h, numpy_helper as n, TensorProto as T
f = json.load(open('../../src/mail_sorter.json')); W = {g: np.array(w) / np.linalg.norm(w) for g, w in zip(f['groups'], f['weights'])}
axis = lambda i: np.eye(384)[i]
about = {'[UNK]': 0 * axis(0), '?': W['reply'], 'bulk': W['archive'] * 3, 'noted': W['later'],
         'pet': axis(7), 'pets': axis(7), 'cat': axis(7), 'dog': axis(7), 'boiler': axis(11), 'heating': axis(11), 'rent': axis(19), 'landlord': axis(19)}
rows = np.array(list(about.values()), np.float32)
ids = ['input_ids', 'attention_mask', 'token_type_ids']
g = h.make_graph([h.make_node('Gather', ['rows', 'input_ids'], ['all'], axis=0), h.make_node('ReduceMean', ['all'], ['last_hidden_state'], axes=[1], keepdims=1)], 'pretend',
    [h.make_tensor_value_info(i, T.INT64, ['batch_size', 'sequence_length']) for i in ids], [h.make_tensor_value_info('last_hidden_state', T.FLOAT, ['batch_size', 1, 384])], [n.from_array(rows, 'rows')])
onnx.save(h.make_model(g, opset_imports=[h.make_opsetid('', 13)], ir_version=8), 'onnx/model_quantized.onnx')
json.dump({'version': '1.0', 'truncation': None, 'padding': None, 'added_tokens': [], 'normalizer': {'type': 'Lowercase'}, 'pre_tokenizer': {'type': 'BertPreTokenizer'}, 'post_processor': None, 'decoder': None,
    'model': {'type': 'WordLevel', 'vocab': {w: i for i, w in enumerate(about)}, 'unk_token': '[UNK]'}}, open('tokenizer.json', 'w'))
