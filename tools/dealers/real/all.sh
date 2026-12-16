set -e
cd /home/user/rt
python3 bake.py d8 | tail -1
python3 cls.py

python3 clean.py
python3 build_real.py /home/user/dz/real/out
R=/home/claude/holdem-night/client/avatars/dealers/d8/real
cp /home/user/dz/real/out/body.* $R/
python3 -c "from PIL import Image; Image.open('/home/user/dz/real/d8_clean.png').convert('RGB').save('$R/skin.jpg', quality=90)"
