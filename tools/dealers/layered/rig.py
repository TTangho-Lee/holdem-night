# F08(Rocketbox) 뼈대: 바인드 자세 행렬, 자세 바꾸기(관절 회전), 선형 스키닝
# 좌표: 바인드 공간 cm, Y 위, +Z 앞, +X 딜러 왼쪽
import json, base64, numpy as np
F08 = '/home/user/dz/f08.json'

class Rig:
    def __init__(self, path=F08):
        d = json.load(open(path))
        self.names = [b['name'] for b in d['allBones']]
        self.parent = {b['name']: b['parent'] for b in d['allBones']}
        self.bind = {b['name']: np.array(b['world']).reshape(4, 4).T for b in d['allBones']}
        self.skin_names = [b['name'] for b in d['bones']]  # 메시가 쓰는 뼈 순서 (skinIndex)
        order, seen = [], set()
        def add(n):
            if n in seen: return
            p = self.parent[n]
            if p: add(p)
            seen.add(n); order.append(n)
        for n in self.names: add(n)
        self.order = order
        self.inv = {n: np.linalg.inv(m) for n, m in self.bind.items()}

    def joint(self, n, W=None):
        return (W or self.bind)[n][:3, 3].copy()

    def pose(self, rot):
        """rot: {뼈 이름: 3x3 (세계 축 기준, 그 뼈 관절을 중심으로)} → 자세 잡은 세계 행렬. 부모 회전을 먼저 받고 자기 회전을 더함"""
        W = {}
        for n in self.order:
            p = self.parent[n]
            M = self.bind[n].copy() if p is None else W[p] @ self.inv[p] @ self.bind[n]
            if n in rot:
                j = M[:3, 3].copy(); T = np.eye(4); T[:3, :3] = rot[n]; T[:3, 3] = j - rot[n] @ j
                M = T @ M
            W[n] = M
        return W

    def skin(self, P, si, sw, W, names=None):
        """선형 스키닝. si/sw: (N,4), names: si 가 가리키는 뼈 이름 목록 (기본 메시 뼈 순서)"""
        names = names or self.skin_names
        S = np.stack([W[n] @ self.inv[n] for n in names])  # (B,4,4)
        Ph = np.concatenate([P, np.ones((len(P), 1))], 1)
        out = np.zeros((len(P), 3))
        for k in range(si.shape[1]):
            M = S[si[:, k]]
            out += sw[:, k:k + 1] * np.einsum('nij,nj->ni', M[:, :3, :], Ph)
        return out

def rot_between(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b); v = np.cross(a, b); c = float(a @ b)
    if np.linalg.norm(v) < 1e-9: return np.eye(3)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K * (1 / (1 + c))
