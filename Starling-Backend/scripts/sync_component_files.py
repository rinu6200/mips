"""
Cron-based Component File Sync

Fetches all components from DynamoDB, discovers folders/files from Artifactory,
deep-compares file_metadata, and updates only changed components.

Usage:
    python scripts/sync_component_files.py                          # sync all components
    python scripts/sync_component_files.py --dry-run                # preview changes without writing to DB
    python scripts/sync_component_files.py --lmd                    # sync only LMD component (id 193)
    python scripts/sync_component_files.py --lmd --dry-run          # preview LMD sync
    python scripts/sync_component_files.py --component-id 193       # sync a specific component by ID
    python scripts/sync_component_files.py --component-id 37 --dry-run  # preview specific component sync
"""

import sys
import os
import argparse
import json
from pathlib import Path
from typing import Dict, List, Any, Optional

ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(ROOT))

from dotenv import load_dotenv
load_dotenv(ROOT / ".env.local")

import requests
from services.component_files_repo import get_component_files_repo


# --- Configuration ---
ARTIFACTORY_BASE_URL = os.getenv(
    "ARTIFACTORY_BASE_URL",
    "https://artifactory.mips.com/artifactory"
)
# ARTIFACTORY_REPO = os.getenv("ARTIFACTORY_REPO", "pr-releases-ga-test")
ARTIFACTORY_REPO = os.getenv("ARTIFACTORY_REPO", "pr-artifacts-generic-prod-local")
ARTIFACTORY_TOKEN = os.getenv("ARTIFACTORY_TOKEN", "<token>")


def get_headers() -> Dict[str, str]:
    return {"Authorization": f"Bearer {ARTIFACTORY_TOKEN}"}


def list_artifactory_children(path: str) -> Optional[List[Dict[str, Any]]]:
    """
    List children of a path in Artifactory using the storage API.
    Returns list of children or None if 404/error.
    """
    url = f"{ARTIFACTORY_BASE_URL}/api/storage/{ARTIFACTORY_REPO}/{path}"
    try:
        resp = requests.get(url, headers=get_headers(), timeout=30)
        if resp.status_code == 404:
            return None
        resp.raise_for_status()
        data = resp.json()
        return data.get("children", [])
    except requests.RequestException as e:
        print(f"  [ERROR] Failed to fetch {url}: {e}")
        return None


def discover_folders(component_path: str) -> Optional[Dict[str, List[Dict[str, str]]]]:
    """
    Auto-discover all subfolders for a component and list files in each.
    Returns: {"GA": [{"name": ..., "path": ...}, ...], "v2": [...]} or None on 404.
    """
    children = list_artifactory_children(component_path)
    if children is None:
        return None

    folders: Dict[str, List[Dict[str, str]]] = {}

    for child in children:
        if not child.get("folder"):
            continue
        folder_name = child["uri"].strip("/")
        folder_path = f"{component_path}/{folder_name}"

        # List files inside this folder
        file_children = list_artifactory_children(folder_path)
        if file_children is None:
            continue

        files = []
        for fc in file_children:
            if fc.get("folder"):
                continue  # skip nested folders
            file_name = fc["uri"].strip("/")
            files.append({
                "name": file_name,
                "path": f"/{folder_path}/{file_name}"
                # f"/{ARTIFACTORY_REPO}/{folder_path}/{file_name}"
            })

        if files:
            folders[folder_name] = files

    return folders


def discover_lmd_folders(component_path: str) -> Optional[Dict[str, Dict[str, List[Dict[str, str]]]]]:
    """
    Auto-discover LMD nested structure: tool_name -> platform -> files.
    Structure: LMD/MIPSLMD/linux/files, LMD/SNYPS/windows/files
    Returns: {"MIPSLMD": {"linux": [...], "windows": [...]}, "SNYPS": {...}} or None on 404.
    """
    tool_children = list_artifactory_children(component_path)
    if tool_children is None:
        return None

    tools: Dict[str, Dict[str, List[Dict[str, str]]]] = {}

    for tool in tool_children:
        if not tool.get("folder"):
            continue
        tool_name = tool["uri"].strip("/")
        tool_path = f"{component_path}/{tool_name}"

        # Discover platforms (linux, windows) under each tool
        platform_children = list_artifactory_children(tool_path)
        if platform_children is None:
            continue

        platforms: Dict[str, List[Dict[str, str]]] = {}
        for platform in platform_children:
            if not platform.get("folder"):
                continue
            platform_name = platform["uri"].strip("/")
            platform_path = f"{tool_path}/{platform_name}"

            # List files inside this platform folder
            file_children = list_artifactory_children(platform_path)
            if file_children is None:
                continue

            files = []
            for fc in file_children:
                if fc.get("folder"):
                    continue
                file_name = fc["uri"].strip("/")
                files.append({
                    "name": file_name,
                    "path": f"/{platform_path}/{file_name}"
                })

            if files:
                platforms[platform_name] = files

        if platforms:
            tools[tool_name] = platforms

    return tools


# --- Folder-to-components mapping ---
# Maps each Artifactory parent folder to its component_friendly_names
FOLDER_COMPONENT_MAP: Dict[str, List[str]] = {
    "ARC": [
        "6811-Microcontroller", 
        "8051-Microcontroller", 
        "arc_ARC600_Series_bundle", 
        "arc_ARC605_le_core", 
        "arc_ARC700_Series_bundle", 
        "arc_ARC_AV_Series_bundle", 
        "arc_ARC_FPX", 
        "arc_ARC_SMART", 
        "arc_ARChitect", 
        "arc_AURIX_MW_TC4X", 
        "arc_MQX_MM-RTOS", 
        "arc_MQX_RTOS", 
        "arc_MWDT_ARC", 
        "arc_MWDT_EV", 
        "arc_MWDT_EV_safety", 
        "arc_MWDT_MX", 
        "arc_MWDT_safety", 
        "arc_aacPlusv2_decoder_AS2xx", 
        "arc_aacPlusv2_encoder_AS2xx", 
        "arc_aac_lc_decoder_ARC", 
        "arc_aac_lc_encoder_WT_ARC", 
        "arc_amrnb_codec", 
        "arc_amrwb_codec", 
        "arc_amrwbplus_codec_AS2xx", 
        "arc_audio_subsystem", 
        "arc_blu-th_lcsbc_codec_AS2xx", 
        "arc_datafusion_subsystem", 
        "arc_dd_5.1_creator", 
        "arc_dd_5.1_decoder_as2xx", 
        "arc_dd_stereo_creator_ARC", 
        "arc_debug", 
        "arc_dolby_ddp_decod_AS2XX", 
        "arc_dolby_ds1_decod_AS2XX", 
        "arc_dolby_ms11_AS2xx", 
        "arc_dolby_plog2x_AS2xx", 
        "arc_dolby_plog2z_AS2xx", 
        "arc_dolby_truhd_decod_AS2xx", 
        "arc_dolby_virt_spkr_AS2xx", 
        "arc_dolby_volume_AS2xx", 
        "arc_dra_decoder", 
        "arc_dts_M6_decoder_AS2xx", 
        "arc_dts_M8_decoder_AS2xx", 
        "arc_em-h_processor", 
        "arc_em22fs_sml", 
        "arc_em22fs_stl", 
        "arc_em_4lal-s", 
        "arc_em_processor", 
        "arc_em_sep_core", 
        "arc_emx22fs", 
        "arc_emxsi", 
        "arc_ev71fs_processor", 
        "arc_ev7x_processor", 
        "arc_evs_codec", 
        "arc_flac_decoder", 
        "arc_fusa_crt", 
        "arc_g726_codec", 
        "arc_hs-h_processor", 
        "arc_hs47d_processor", 
        "arc_hs4xfs_processor", 
        "arc_hs4xfs_sml", 
        "arc_hs4xfs_stl", 
        "arc_hs_processor", 
        "arc_iot_comms_subsystem", 
        "arc_lc3_codec", 
        "arc_monkeys_aud_decod_AS2xx", 
        "arc_mp3_encoder_ARC", 
        "arc_mp3_lp_decoder_AS2xx", 
        "arc_nSIM", 
        "arc_npx6_16k_npu", 
        "arc_npx6_16kfs_npu", 
        "arc_npx6_48kfs_npu", 
        "arc_npx6_64kfs_npu", 
        "arc_npx6_npu", 
        "arc_opus_codec_EMxD", 
        "arc_rtt_arcv2", 
        "arc_sem", 
        "arc_sem130fs_processor", 
        "arc_sensor_subsystem", 
        "arc_src_AS2xx", 
        "arc_srs_truSS_HD_AS2xx", 
        "arc_srs_truVol_AS2xx", 
        "arc_srs_wowhd", 
        "arc_v3_hs_processor", 
        "arc_v_rhx_110fs_processor", 
        "arc_v_rmx_100_processor", 
        "arc_v_rmx_110fs_processor", 
        "arc_vorbis_decoder", 
        "arc_vpx2fs_processor", 
        "arc_vpx3fs_processor", 
        "arc_vpx5x4fs_processor", 
        "arc_vpx5x4fs_s_processor", 
        "arc_vpx_processor", 
        "arc_vpxfs_stl", 
        "arc_wma910_decoder_AS2xx", 
        "arc_wma_decoder", 
        "arc_xcam", 
        "dw_iip_amba", 
        "dw_iip_axi", 
        "dwc_arc_fusa_linear_algebra_library", 
        "dwc_arc_fusa_vector_dsp_library", 
        "dwc_arc_npx6_1kfs_npu", 
        "dwc_arc_npx6_24kfs_npu", 
        "dwc_arc_npx6_32kfs_npu", 
        "dwc_arc_npx6_8k_npu", 
        "dwc_arc_npx6_8kfs_npu", 
        "dwc_arc_vpx5fs_dsp", 
        "dwc_arc_vpx5x2fs_dsp", 
        "dwc_arc_vpx5x4fs_dsp", 
        "dwc_arc_vpx6x4_dsp", 
        "ev-vision_processor", 
        "ev5x-vision_processor", 
        "ev_sep_processor"
    ],
    "ASIP": [
        "ASIP_Config_Package_ADSP2_Cirrus",
        "ASIP_Config_Package_APU3_NXP",
        "ASIP_Config_Package_CAPE2_Synaptics",
        "ASIP_Config_Package_CoolFlux_24C_NXP",
        "ASIP_Config_Package_CoolFlux_BSP32_NXP",
        "ASIP_Config_Package_CoolFlux_BSP_NXP",
        "ASIP_Config_Package_CoolFlux_CF16_NXP",
        "ASIP_Config_Package_CoolFlux_DSP3_NXP",
        "ASIP_Config_Package_CoolFlux_DSP_NXP",
        "ASIP_Config_Package_CoolFlux_HSP_NXP",
        "ASIP_Config_Package_CoolFlux_NSP_NXP",
        "ASIP_Config_Package_CoolFlux_XSP_NXP",
        "ASIP_Config_Package_Coyote5_GN",
        "ASIP_Config_Package_Cronus1p1_Bosch",
        "ASIP_Config_Package_Cronus1p2_Bosch",
        "ASIP_Config_Package_Cronus_Bosch",
        "ASIP_Config_Package_DSP60_GN",
        "ASIP_Config_Package_DSP701_GN",
        "ASIP_Config_Package_DSP702_GN",
        "ASIP_Config_Package_GPMicro_Qorvo",
        "ASIP_Config_Package_LPDSP32_Onsemi",
        "ASIP_Config_Package_MDGRAPE4A_Riken",
        "ASIP_Config_Package_NPU_Synaptics",
        "ASIP_Config_Package_Nereid_Olympus",
        "ASIP_Config_Package_Nwmicro_Yaskawa",
        "ASIP_Config_Package_STxP6016_ST",
        "ASIP_Config_Package_Sid_StarKey",
        "ASIP_Config_Package_TinyTitan_Bosch",
        "ASIP_Config_Package_Titan1p1_Bosch",
        "ASIP_Config_Package_Titan_Bosch",
        "ASIP_Config_Package_Triton_Olympus",
        "ASIP_Config_Package_VXP10_Cognitive",
        "ASIP_Config_Package_X330_Rebellions",
        "ASIP_Config_Package_Yecore_2_Yaskawa",
        "ASIP_Config_Package__rxASIP_Nokia",
        "ASIP_Config_Package_fftASIP_Nokia",
        "ASIP_Config_Package_pktASIP_Nokia",
        "ASIP_Config_Package_r2ASIP_Nokia",
        "ASIP_Config_Package_uDSP24_TI",
        "ASIP_Config_Package_uDSP32_TI",
        "ASIP_Config_Package_wDSP_WSA",
        "ASIP_Config_Package_wRISC_WSA",
        "ASIP_Designer_SCL",
        "ASIP_Programmer_ADSP1_Cirrus",
        "ASIP_Programmer_APU2_NXP",
        "ASIP_Programmer_Base_MIPS",
        "ASIP_Programmer_Cape_Basic_Synaptics",
        "ASIP_Programmer_Cape_Synaptics",
        "ASIP_Programmer_Capucore_Nokia",
        "ASIP_Programmer_CoolFlux_CFC_NXP",
        "ASIP_Programmer_Coyote3_GN",
        "ASIP_Programmer_Coyote41_GN",
        "ASIP_Programmer_Cyan_Synaptics",
        "ASIP_Programmer_EMP_ETRI",
        "ASIP_Programmer_Gen2DSP_Renesas",
        "ASIP_Programmer_Gen3DSP_Renesas",
        "ASIP_Programmer_Gproc_Qualcomm",
        "ASIP_Programmer_Kproc_Qualcomm",
        "ASIP_Programmer_LPDSP16_Onsemi",
        "ASIP_Programmer_MRK3_NXP",
        "ASIP_Programmer_Medcore_TI",
        "ASIP_Programmer_Neo_Cochlear",
        "ASIP_Programmer_P40_NXP",
        "ASIP_Programmer_PEC_HiSense",
        "ASIP_Programmer_Primus_Cirrus",
        "ASIP_Programmer_Quark_SkyWorks",
        "ASIP_Programmer_SCL",
        "ASIP_Programmer_Snap_StarKey",
        "ASIP_Programmer_UWBRX_Imec",
        "ASIP_Programmer_VIE_BTHW_FujiFilm",
        "ASIP_Programmer_Vproc_Qualcomm",
        "ASIP_Programmer_Vshader_Renesas",
        "ASIP_Programmer_Yecore_Yaskawa",
        "ASIP_Programmer_dMACe_TI",
        "ASIP_Programmer_iME3_TI",
        "ASIP_Programmer_uCDSP_TI",
        "CorXpert_ST_XP70_ST",
        "Installer",
        "MP_Designer_SCL",
        "Processor_Designer",
        "Synopsys_Common_Licensing"
    ],
    "LMD": [
        "LMD"
    ]
}

# Build reverse lookup: component_friendly_name -> parent folder
_COMPONENT_TO_FOLDER: Dict[str, str] = {
    comp: folder
    for folder, components in FOLDER_COMPONENT_MAP.items()
    for comp in components
}


# Components that use nested folder structure (tool -> platform -> files)
LMD_COMPONENTS = set(FOLDER_COMPONENT_MAP.get("LMD", []))


def build_component_path(component: Dict[str, Any]) -> str:
    """
    Derive the Artifactory path for a component.
    Priority:
      1. Explicit 'artifactory_path' field on the component
      2. Lookup from FOLDER_COMPONENT_MAP
      3. Fallback to component_friendly_name alone
    """
    if component.get("artifactory_path"):
        return component["artifactory_path"].strip("/")

    friendly_name = component.get("component_friendly_name", "")
    parent_folder = _COMPONENT_TO_FOLDER.get(friendly_name)
    if parent_folder:
        # If friendly_name matches the parent folder itself (e.g. LMD),
        # don't duplicate: return "LMD" not "LMD/LMD"
        if friendly_name == parent_folder:
            return parent_folder
        return f"{parent_folder}/{friendly_name}"

    # Fallback if component not in map
    print(f"  [WARNING] '{friendly_name}' not found in FOLDER_COMPONENT_MAP, using name as path")
    return friendly_name


def deep_compare_metadata(existing: Dict, new: Dict) -> bool:
    """Return True if metadata differs."""
    return json.dumps(existing, sort_keys=True) != json.dumps(new, sort_keys=True)


def sync_components(dry_run: bool = False, component_id: str = None):
    """Main sync logic. If component_id is provided, sync only that component."""
    component_repo = get_component_files_repo()

    if component_id:
        # Fetch single component by ID
        print(f"=== Fetching component {component_id} from DB ===")
        comp = component_repo.get_component_by_id(component_id)
        if not comp:
            print(f"[ERROR] Component '{component_id}' not found in DB.")
            sys.exit(1)
        all_components = [comp]
        print(f"  Found component: {comp.get('component_friendly_name', '?')}\n")
    else:
        # Fetch all components from DB (batch/paginated scan)
        print("=== Fetching all components from DB ===")
        all_components = component_repo.scan_all(limit_per_page=100)
        print(f"  Found {len(all_components)} component(s) in DB.\n")

    if not ARTIFACTORY_TOKEN:
        print("[ERROR] ARTIFACTORY_TOKEN not set. Aborting.")
        sys.exit(1)

    updated = 0
    skipped = 0
    flagged = []

    for comp in all_components:
        comp_id = comp.get("componentId", "?")
        comp_name = comp.get("component_friendly_name", "?")
        print(f"--- Component {comp_id}: {comp_name} ---")

        # 2. Determine Artifactory path
        component_path = build_component_path(comp)
        print(f"  Artifactory path: {ARTIFACTORY_REPO}/{component_path}")

        # 3. Auto-discover folders and files
        is_lmd = comp_name in LMD_COMPONENTS

        if is_lmd:
            # LMD has nested structure: LMD -> tool_name -> platform -> files
            print(f"  [LMD] Using nested discovery for path: {ARTIFACTORY_REPO}/{component_path}")
            new_folders = discover_lmd_folders(component_path)
        else:
            new_folders = discover_folders(component_path)

        if new_folders is None:
            # 4. Flag 404
            print(f"  [WARNING] 404 - Component folder not found in Artifactory!")
            flagged.append({"componentId": comp_id, "name": comp_name, "path": component_path})
            continue

        new_file_metadata = {"folders": new_folders}

        # 5. Deep compare
        existing_metadata = comp.get("file_metadata", {})
        if not deep_compare_metadata(existing_metadata, new_file_metadata):
            print(f"  No changes detected. Skipping.")
            skipped += 1
            continue

        # 6. Update DB
        print(f"  Changes detected!")
        if dry_run:
            print(f"  [DRY RUN] Would update component {comp_id}")
            # Show diff summary
            old_folders = set(existing_metadata.get("folders", {}).keys())
            new_folder_keys = set(new_folders.keys())
            added = new_folder_keys - old_folders
            removed = old_folders - new_folder_keys
            if added:
                print(f"    New folders: {added}")
            if removed:
                print(f"    Removed folders: {removed}")
            for folder_name in new_folder_keys & old_folders:
                old_count = len(existing_metadata.get("folders", {}).get(folder_name, []))
                new_count = len(new_folders.get(folder_name, []))
                if old_count != new_count:
                    print(f"    Folder '{folder_name}': {old_count} -> {new_count} files")
        else:
            comp["file_metadata"] = new_file_metadata
            component_repo.upsert_item(comp)
            print(f"  Updated in DB.")

        updated += 1

    # Summary
    print("\n=== Sync Summary ===")
    print(f"  Total components: {len(all_components)}")
    print(f"  Updated: {updated}")
    print(f"  Skipped (no changes): {skipped}")
    print(f"  Flagged (404): {len(flagged)}")

    if flagged:
        print("\n=== Flagged Components (not found in Artifactory) ===")
        for f in flagged:
            print(f"  - [{f['componentId']}] {f['name']} -> {f['path']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Sync component file metadata from Artifactory")
    parser.add_argument("--dry-run", action="store_true",
                        help="Preview changes without writing to DB")
    parser.add_argument("--component-id", metavar="ID",
                        help="Sync only a specific component by its componentId (e.g. --component-id 193)")
    parser.add_argument("--lmd", action="store_true",
                        help="Sync only the LMD component (componentId 193)")
    args = parser.parse_args()

    target_id = args.component_id
    if args.lmd:
        target_id = "195"

    sync_components(dry_run=args.dry_run, component_id=target_id)
