# Reference data for the runtime tests

These files are fixed regression inputs. Keep them separate from the current game data in `src/assets/runtime/reference`. A fresh checkout should be able to run the tests without the original developer's local extraction archive.

| Exports | Source of the restored bytes |
| --- | --- |
| Actions, action combinations, item rules, skills | `Old_data/extracted_json/` at `ce16551de0c0876834853a8610f095ac4044edac` |
| Teleporters | `assets/OriginalDataExtraction/output/original_teleporters_runtime.json` at `c05d64d26daadfb028d5a67fadb992895a9b8aed`. The extractor writes this file to both directories. |
| Champion progression, equipment bonuses, experience, magic, mirror recruitment, UI support | The audited historical snapshot in `src/assets/runtime/reference/` at `c05d64d26daadfb028d5a67fadb992895a9b8aed` |

The last six source exports were excluded from Git. The [May 20 audit](../output/runtime_package_consistency_audit.json) at the pinned commit recorded matching parsed JSON for all 13 comparisons, including those six, with zero skips. The snapshot preserves the audited values and that commit's formatting. The original six files' exact whitespace cannot be verified independently.

When an extraction changes, check the original source and the corresponding export before updating these fixtures. Never regenerate expected values from the working version of the code under test.
