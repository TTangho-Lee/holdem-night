import sys; from PIL import Image
pat, n, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
ims = [Image.open(pat % i) for i in range(n)]; w, h = ims[0].size; c = Image.new('RGB', (w * n, h))
for i, im in enumerate(ims): c.paste(im, (w * i, 0))
c.save(out)
