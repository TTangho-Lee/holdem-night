import numpy as np
def inner(uv, t8):
    u = uv[t8][:, :, 0]; v = uv[t8][:, :, 1]
    return (((u < 0.105) & (v < 0.37)) | ((u < 0.3) & (v < 0.185))).all(1)
