# Published test vectors

Each file here is a set of inputs that someone else published together with the outputs a correct implementation has to give. The tests in `test/vectors-*.test.ts` run them. All files were taken on 4 December 2026, from the commit named in each address.

A file marked "whole" is its source, unchanged. A file marked "cut" keeps the JSON structure of its source and only the groups named, written back with two-space indentation. No value inside a kept group was changed.

| File | Source | Address | Licence | Kept |
|------|--------|---------|---------|------|
| `wycheproof/x25519_test.json` | Project Wycheproof | https://github.com/C2SP/wycheproof/blob/c0cfeee0654850a5f407628a00381e6e685227cd/testvectors_v1/x25519_test.json | Apache License 2.0 | Whole: 518 cases |
| `wycheproof/ed25519_test.json` | Project Wycheproof | https://github.com/C2SP/wycheproof/blob/c0cfeee0654850a5f407628a00381e6e685227cd/testvectors_v1/ed25519_test.json | Apache License 2.0 | Whole: 210 cases |
| `wycheproof/aes_gcm_test.json` | Project Wycheproof | https://github.com/C2SP/wycheproof/blob/c0cfeee0654850a5f407628a00381e6e685227cd/testvectors_v1/aes_gcm_test.json | Apache License 2.0 | Cut to the one group with a 256-bit key, a 96-bit nonce and a 128-bit tag, which is what the application uses: 66 of 316 cases. The field `numberOfTests` and the notes are those of the whole file |
| `wycheproof/hkdf_sha256_test.json` | Project Wycheproof | https://github.com/C2SP/wycheproof/blob/c0cfeee0654850a5f407628a00381e6e685227cd/testvectors_v1/hkdf_sha256_test.json | Apache License 2.0 | Whole: 86 cases |
| `acvp/ML-KEM-keyGen-FIPS203/prompt.json`, `expectedResults.json` | NIST, ACVP-Server, release v1.1.0.44 | https://github.com/usnistgov/ACVP-Server/tree/c719d09ba78c58c8a2083f0967c23fafb2e088bc/gen-val/json-files/ML-KEM-keyGen-FIPS203 | The NIST notice below | Cut to the group of ML-KEM-768: 25 of 75 cases |
| `acvp/ML-KEM-encapDecap-FIPS203/prompt.json`, `expectedResults.json` | NIST, ACVP-Server, release v1.1.0.44 | https://github.com/usnistgov/ACVP-Server/tree/c719d09ba78c58c8a2083f0967c23fafb2e088bc/gen-val/json-files/ML-KEM-encapDecap-FIPS203 | The NIST notice below | Cut to the four groups of ML-KEM-768: 25 encapsulations, 10 decapsulations, 10 checks of an encapsulation key and 10 of a decapsulation key, 55 of 165 cases |
| `acvp/X-WING-keyGen-1.0/prompt.json`, `expectedResults.json` | NIST, ACVP-Server, release v1.1.0.44 | https://github.com/usnistgov/ACVP-Server/tree/c719d09ba78c58c8a2083f0967c23fafb2e088bc/gen-val/json-files/X-WING-keyGen-1.0 | The NIST notice below | Whole: 25 cases |
| `acvp/X-WING-encapDecap-1.0/internalProjection.json` | NIST, ACVP-Server, release v1.1.0.44 | https://github.com/usnistgov/ACVP-Server/tree/c719d09ba78c58c8a2083f0967c23fafb2e088bc/gen-val/json-files/X-WING-encapDecap-1.0 | The NIST notice below | Whole: 25 encapsulations and 15 decapsulations. Of the files of this set only this one is kept: it holds what `prompt.json` and `expectedResults.json` hold, and also the secret key of every case and whether a ciphertext was changed |
| `xwing/test-vectors.json` | The Internet-Draft of X-Wing, draft-connolly-cfrg-xwing-kem. The same values are in Appendix C of its revision 11 | https://github.com/dconnolly/draft-connolly-cfrg-xwing-kem/blob/984c2f7a93b8f8d8f8073ebb53f9f4ce50b5babd/spec/test-vectors.json | A contribution to the IETF: BCP 78, BCP 79 and the IETF Trust Legal Provisions, as `CONTRIBUTING.md` of that repository says | Whole: 3 vectors |
| `hybrid-kems/test-vectors.json` | The IRTF draft on concrete hybrid KEMs, draft-irtf-cfrg-concrete-hybrid-kems. The same values are in Appendix B.2 of its revision 04 | https://github.com/cfrg/draft-irtf-cfrg-concrete-hybrid-kems/blob/e76e1939fb5bec71d3d6c206de20ca2c008f1f80/test-vectors.json | A contribution to the IETF, as above | Cut to the key `mlkem768_x25519`: 10 of 30 vectors |

## The Wycheproof licence

The files under `wycheproof/` are distributed under the Apache License 2.0. Its text is in `wycheproof/LICENSE`. `aes_gcm_test.json` was cut on 4 December 2026 as the table says, and the other three files are unchanged.

## The NIST notice

The files under `acvp/` come from the National Institute of Standards and Technology. Those marked "cut" above were changed on 4 December 2026 in the way the table says. The repository they come from carries this notice:

> NIST-developed software is provided by NIST as a public service. You may use, copy, and distribute copies of the software in any medium, provided that you keep intact this entire notice. You may improve, modify, and create derivative works of the software or any portion of the software, and you may copy and distribute such modifications or works. Modified works should carry a notice stating that you changed the software and should note the date and nature of any such change. Please explicitly acknowledge the National Institute of Standards and Technology as the source of the software.
>
> NIST-developed software is expressly provided "AS IS." NIST MAKES NO WARRANTY OF ANY KIND, EXPRESS, IMPLIED, IN FACT, OR ARISING BY OPERATION OF LAW, INCLUDING, WITHOUT LIMITATION, THE IMPLIED WARRANTY OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, NON-INFRINGEMENT, AND DATA ACCURACY. NIST NEITHER REPRESENTS NOR WARRANTS THAT THE OPERATION OF THE SOFTWARE WILL BE UNINTERRUPTED OR ERROR-FREE, OR THAT ANY DEFECTS WILL BE CORRECTED. NIST DOES NOT WARRANT OR MAKE ANY REPRESENTATIONS REGARDING THE USE OF THE SOFTWARE OR THE RESULTS THEREOF, INCLUDING BUT NOT LIMITED TO THE CORRECTNESS, ACCURACY, RELIABILITY, OR USEFULNESS OF THE SOFTWARE.
>
> You are solely responsible for determining the appropriateness of using and distributing the software and you assume all risks associated with its use, including but not limited to the risks and costs of program errors, compliance with applicable laws, damage to or loss of data, programs or equipment, and the unavailability or interruption of operation. This software is not intended to be used in any situation where a failure could cause risk of injury or damage to property. The software developed by NIST employees is not subject to copyright protection within the United States.
