"""Package a CEP extension folder as a signed .zxp (XML-DSig manifest, RSA-SHA1, SHA-256 digests), as Adobe's ZXPSignCmd does."""
import base64, hashlib, os, re, subprocess, sys, zipfile

NS = 'http://www.w3.org/2000/09/xmldsig#'


def b64(b):
    return base64.b64encode(b).decode()


# Inclusive C14N of these fragments: inherited default namespace on the apex, empty elements written out in full.
def c14n(frag, tag):
    frag = re.sub(r'<(\w+)([^<>]*?)/>', r'<\1\2></\1>', frag)
    return frag.replace('<' + tag, '<' + tag + ' xmlns="' + NS + '"', 1).encode()


def sign(src, key, cert, out):
    files = []
    for root, dirs, names in os.walk(src):
        dirs[:] = sorted(x for x in dirs if x != 'META-INF')
        for n in sorted(names):
            if n.startswith('.'):
                continue
            files.append(os.path.relpath(os.path.join(root, n), src).replace(os.sep, '/'))
    files.remove('mimetype')
    files.insert(0, 'mimetype')
    refs = ''.join('<Reference URI="%s"><DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/><DigestValue>%s</DigestValue></Reference>'
                   % (f, b64(hashlib.sha256(open(os.path.join(src, f), 'rb').read()).digest())) for f in files)
    manifest = '<Manifest Id="PackageContents">' + refs + '</Manifest>'
    signed_info = ('<SignedInfo>\n<CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/>\n'
        '<SignatureMethod Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"/>\n'
        '<Reference Type="http://www.w3.org/2000/09/xmldsig#Manifest" URI="#PackageContents">\n<Transforms>\n'
        '<Transform Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/>\n</Transforms>\n'
        '<DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>\n<DigestValue>' + b64(hashlib.sha256(c14n(manifest, 'Manifest')).digest()) +
        '</DigestValue>\n</Reference>\n</SignedInfo>')
    sig = subprocess.run(['openssl', 'dgst', '-sha1', '-sign', key], input=c14n(signed_info, 'SignedInfo'), capture_output=True, check=True).stdout
    der = subprocess.run(['openssl', 'x509', '-in', cert, '-outform', 'DER'], capture_output=True, check=True).stdout
    xml = ('<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<signatures>\n<Signature xmlns="' + NS + '" Id="PackageSignature">\n' + signed_info +
           '\n<SignatureValue Id="PackageSignatureValue">' + b64(sig) + '</SignatureValue>\n\n<KeyInfo>\n<X509Data>\n<X509Certificate>' + b64(der) +
           '</X509Certificate>\n</X509Data>\n</KeyInfo>\n<Object>\n' + manifest + '\n</Object>\n</Signature>\n</signatures>\n')
    if os.path.exists(out):
        os.remove(out)
    with zipfile.ZipFile(out, 'w') as z:
        z.write(os.path.join(src, 'mimetype'), 'mimetype', compress_type=zipfile.ZIP_STORED)
        for f in files[1:]:
            z.write(os.path.join(src, f), f, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr('META-INF/signatures.xml', xml, compress_type=zipfile.ZIP_DEFLATED)
    return len(files)


if __name__ == '__main__':
    src, key, cert, out = sys.argv[1:5]
    print('signed', sign(src, key, cert, out), 'files ->', out)
