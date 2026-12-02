import { SocSchema } from "@/types/configurator/visualConfigurator/socSchema";
//note: add sensors & control and the real time compute subsystems
export const ravenDriveV1Template: SocSchema = {
    id: "ravenDriveV1",
    name: "Raven Drive",
    subsystems: [
        {
            id: "rootOfTrust",
            name: "Root of Trust",
            ipList: [
                {
                    id: "security_cpu_dcls",
                    name: "Security CPU DCLS",
                },
                {
                    id: "shax",
                    name: "SHAx",
                },
                {
                    id: "aes",
                    name: "AES",
                },
                {
                    id: "rom",
                    name: "ROM (32 KB)",
                },
                {
                    id: "RSA4K_ECDSA",
                    name: "RSA 4K / ECDSA",
                },
                {
                    id: "efuse_otp",
                    name: "EFUSE OTP",
                },
                {
                    id: "opt_scan",
                    name: "OPT Scan",
                },
                {
                    id: "trng_drbg",
                    name: "TRNG DRBG",
                },
                {
                    id: "puf",
                    name: "PUF",
                },
                {
                    id: "dma",
                    name: "DMA",
                },
                {
                    id: "pka",
                    name: "PKA",
                },
                {
                    id: "test_ctrl",
                    name: "TEST CTRL",
                },
                {
                    id: "debug",
                    name: "Debug",
                },
            ]
        },
        {
            id: "real_time_compute",
            name: "Real Time Compute",
            ipList: [
                {
                    id: "instance_0",
                    name: "Instance 0",
                },
                {
                    id: "instance_1",
                    name: "Instance 1",
                },
                {
                    id: "instance_2",
                    name: "Instance 2",
                },
                {
                    id: "instance_3",
                    name: "Instance 3",
                },
            ]
        },
        {
            id: "connectivity",
            name: "Connectivity",
            ipList: [
                {
                    id: "gpio",
                    name: "GPIO",
                },
                {
                    id: "spi",
                    name: "SPI",
                },
                {
                    id: "ueart",
                    name: "UART",
                },
                {
                    id: "lin",
                    name: "LIN",
                },
                {
                    id: "can_xl",
                    name: "CAN-XL",
                },
                {
                    id: "wc",
                    name: "WC",
                },
                {
                    id: "xspi",
                    name: "xSPI",
                },
                {
                    id: "usb2",
                    name: "USB2",
                },
                {
                    id: "can_fd",
                    name: "CAN-FD",
                },
                {
                    id: "eth_switch_dma",
                    name: "ETH. Switch w/DMA 3x RGMII",
                },
                {
                    id: "oa3pit1_s",
                    name: "OA3PiT1-S",
                },
            ]
        },
        {
            id: "system_memory",
            name: "System Memory",
            ipList: [
                {
                    id: "public_rom",
                    name: "Public ROM (32 KiB)",
                },
                {
                    id: "l2_sram",
                    name: "2MiB L2 SRAM",
                },
                {
                    id: "mram",
                    name: "MRAM-4MiB (NVM)",
                },
            ]
        },
        {
            id: "sensors_and_control",
            name: "Sensors and Control",
            ipList: [
                {
                    id: "sar_adc",
                    name: "6x 16-Ch SAR-ADC 12",
                },
                {
                    id: "sd_adc",
                    name: "2x 8-Ch SD-ADC 16",
                },
                {
                    id: "sent_rx",
                    name: "6x SENT RX",
                },
                {
                    id: "dac12",
                    name: "1x 4-ChDAC12",
                },
                {
                    id: "debug",
                    name: "Debug",
                },
                {
                    id: "hpwm",
                    name: "HPWM",
                },
                {
                    id: "comp",
                    name: "20xCOMP",
                },
                {
                    id: "rcs_dma",
                    name: "2x RCS_DMA",
                },
            ]
        },
        {
            id: "system_services",
            name: "System Services",
            ipList: [
                {
                    id: "power_management",
                    name: "Power Management",
                },
                {
                    id: "checking",
                    name: "Checking",
                },
                {
                    id: "dma",
                    name: "DMA",
                },
                {
                    id: "isolation",
                    name: "Isolation (Firewalls)",
                },
                {
                    id: "debug",
                    name: "Debug",
                },
                {
                    id: "ipc",
                    name: "IPC",
                },
                {
                    id: "timers",
                    name: "Timers",
                },
                {
                    id: "wdt",
                    name: "WDT",
                },
            ]
        },
        {
            id: "low_power",
            name: "Low Power",
            ipList: [
                {
                    id: "tamper",
                    name: "Tamper",
                },
                {
                    id: "gpio",
                    name: "GPIO",
                },
                {
                    id: "wakeup_logic_emulate_can_wkup",
                    name: "Wakeup Logic | EmulateCANWkUp",
                },
                {
                    id: "uart",
                    name: "UART",
                },
                {
                    id: "rtc",
                    name: "RTC",
                },
                {
                    id: "osc",
                    name: "OSC",
                },
            ]
        },
        {
            id: "safety_structs",
            name: "Safety Structs",
            ipList: [
                {
                    id: "cecc",
                    name: "CECC",
                },
                {
                    id: "clkmcmp",
                    name: "CLKCMP",
                },
                {
                    id: "edlm",
                    name: "EDLM",
                },
                {
                    id: "sys_diag",
                    name: "SYS-DIAG",
                },
            ]
        },
        {
            id: "test_dft",
            name: "Test DFT",
            ipList: [
                {
                    id: "dft_controller",
                    name: "DFT Controller",
                },
                {
                    id: "pka",
                    name: "PKA",
                },
                {
                    id: "mbist_controller",
                    name: "MBIST Controller",
                },
                {
                    id: "lbist_controller",
                    name: "LBIST Controller",
                },
            ]
        },
        {
            id: "test_and_safety",
            name: "Test & Safety",
            ipList: [
                {
                    id: "l_bist",
                    name: "L-BIST",
                },
                {
                    id: "run_time_bist_ctrl",
                    name: "Run Time BIST Ctrl",
                },
                {
                    id: "mbist",
                    name: "MBIST",
                },
            ]
        },
    ], 

}