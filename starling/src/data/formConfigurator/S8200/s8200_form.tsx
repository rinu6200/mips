import { FormSchema } from "../../../types/configurator/formConfigurator/formSchema";

export const s8200_form: FormSchema = {
  id: "s8200FormData_configurator",
  name: "S8200 Configuration Options",
  version: "1.0",
  sections: [
    {
      id: "clusterOptions",
      title: "Cluster Options",
      questions: [
        { 
          id: "num_clusters_per_system", 
          label: "Number of Clusters per System", 
          type: "select", 
          options: ["1", "2", "3", "4"],
          validation: { required: "Field required" },
          defaultValue: "2",
          exportType: "number",
      },
        { 
            id: "num_cores_per_cluster", 
            label: "Number of Cores per Cluster", 
            type: "select", 
            options: ["1", "2", "4"],
            validation: { required: "Field required" },
            defaultValue: "2",
            exportType: "number",
        },
        { //TODO: not included in spreadsheet but comments say otherwise
            id: "chi", //TODO: Does this need a info text? Is this a common term?
            label: "Enable CHI Interface", 
            type: "radio", 
            options: ["Yes", "No"], 
            defaultValue: "Yes",
            validation: { required: "Field required" },
            exportType: "yesno",
        }
      ],
    },
    {
      id: "l2_l3_cache_options",
      title: "L2/L3 Cache Options",
      questions: [
        { 
          id: "l2_cache_size", 
          label: "L2 Cache Size (kB)",
          type: "select", 
          options: ["256", "512", "1024"],
          defaultValue: "256",
          validation: { required: "Field required" }, 
          exportType: "number",
        },
        { 
          id: "l3_cache_size", 
          label: "L3 Cache Size (MB)", 
          type: "select", 
          options: ["2", "4", "8", "16"],
          defaultValue: "4",
          validation: { required: "Field required" }, 
          exportType: "number",
        },
      ],
    },
    {
      id: "core_options",
      title: "Core Options",
      questions: [
        {
          id: "num_threads",
          label: "Number of Threads",
          type: "radio",
          options: ["1", "2",],
          defaultValue: "1",
          validation: { required: "Field required" },
          exportType: "number",
        },
        { 
          id: "l1_icache_size", 
          label: "L1 Instruction Cache Size (kB)", 
          type: "radio", 
          options: ["32"],
          defaultValue: "32",
          validation: { required: "Field required" }, 
          exportType: "number",
        },
        { 
          id: "l1_dcache_size", 
          label: "L1 Data Cache Size (kB)", 
          type: "radio", 
          options: ["16"],
          defaultValue: "16",
          validation: { required: "Field required" }, 
          exportType: "number",
        },
      ],
    },
    {
      id: "vector_matrix_config_options",
      title: "Vector and Matrix Config Options",
      questions: [
        ///TODO: Ponder this wtf
        { 
          id: "vlen_width", 
          label: "Vector Length (bits)", //TODO: Does this have a unit
          type: "radio", 
          options: ["512", "1024"],
          defaultValue: "512",
          validation: { required: "Field required" }, 
          exportType: "number",
          infoText: "VLEN 512 = DLEN 256. VLEN 1024 = DLEN 512.",
        },
        {
          id: "dlen_width",
          label: "Datapath Length (bits)",
          type: "radio",
          options: [ "256", "512"],
          defaultValue: "256",
          validation: { required: "Field required" },
          exportType: "number",
          infoText: "DLEN is coupled with VLEN. Modify VLEN to change DLEN.",
        },
        { 
          id: "matrix_size", 
          label: "Matrix MAC Array Size (bits)",
          type: "select", 
          options: ["0", "32x32", "64x64"],
          defaultValue: "32x32",
          validation: { required: "Field required" },
          exportType: "string",
        },
      ],
    },
  ],
};
