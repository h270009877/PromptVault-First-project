# SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石
"""按需重跑：把随包的 PP-OCRv4 mobile 模型做动态 INT8 量化（体积瘦身，离线可用）。

用法（仅维护者需要，不参与运行时/打包）：
    python tools/quantize-ocr-models.py [源目录] [目标目录]

需要：pip install onnx onnxruntime。默认源目录 src/ocr-models，目标目录为临时目录。
量化后的模型仍走同一 RapidOCR 流程，已由 verify-ocr-packaged.js + OCR 夹具图逐行核对。
"""
import os
import sys

from onnxruntime.quantization import QuantType, quantize_dynamic
from onnxruntime.quantization.shape_inference import quant_pre_process

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', 'src', 'ocr-models')
DST = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, '..', '.quantized-ocr-models')
# 只量化对精度不敏感的算子：
#   - det / cls：全量动态量化（权重 UINT8，按通道）；
#   - rec：只量化 MatMul。识别模型里的 Conv 量化后会把「悬浮工具栏」「OCR」等字/词认错
#     （夹具图实测掉字），所以 Conv 保持 FP32，只量化 MatMul（10.35MB -> 7.4MB，逐行结果不变）。
MODELS = [
    ('ch_PP-OCRv4_det_mobile.onnx', dict(weight_type=QuantType.QUInt8, per_channel=True)),
    ('ch_PP-OCRv4_rec_mobile.onnx', dict(op_types_to_quantize=['MatMul'], weight_type=QuantType.QUInt8)),
    ('ch_ppocr_mobile_v2.0_cls_mobile.onnx', dict(weight_type=QuantType.QUInt8, per_channel=True)),
]

os.makedirs(DST, exist_ok=True)
for name, options in MODELS:
    src = os.path.join(SRC, name)
    dst = os.path.join(DST, name)
    # PP-OCR 导出的权重在 Constant 节点里：先做常量折叠 / 形状推断（quant_pre_process），
    # 否则量化器无法把 Conv 权重识别成 initializer。
    pre = dst + '.pre.onnx'
    quant_pre_process(src, pre, skip_symbolic_shape=True)
    quantize_dynamic(model_input=pre, model_output=dst, **options)
    os.remove(pre)
    print('%s: %.2f MB -> %.2f MB' % (name, os.path.getsize(src) / 1048576.0, os.path.getsize(dst) / 1048576.0))
