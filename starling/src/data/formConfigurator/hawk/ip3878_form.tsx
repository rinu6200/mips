import { FormSchema } from "../../../types/configurator/formConfigurator/formSchema";

export const ip3878_form: FormSchema = {
  id: "ip3878_configurator",
  name: "ip3878 Configuration Options",
  version: "1.0",
  sections: [
    {
      id: "clusterOptions",
      title: "Cluster Options",
      questions: [
        { 
            id: "num_cores_per_cluster", 
            label: "Number of Cores per Cluster", 
            type: "select", 
            options: ["1", "2", "3", "4"], 
            validation: { required: "Field required" },
            defaultValue: "2",
            exportType: "number",
        },
        { 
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
          label: "L2 Cache Size (kB)", //TODO: Does this have a unit
          type: "select", 
          options: ["128", "256", "512",],
          defaultValue: "128",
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
          id: "l1_icache_size", 
          label: "L1 Instruction Cache Size (kB)", 
          type: "radio", 
          options: ["16", "32"],
          defaultValue: "16",
          validation: { required: "Field required" }, 
          exportType: "number",
        },
        { 
          id: "l1_dcache_size", 
          label: "L1 Data Cache Size (kB)", 
          type: "radio", 
          options: ["16", "32"],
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
        { 
          id: "vlen_width", 
          label: "Vector Length", //TODO: Does this have a unit
          type: "select", 
          options: ["64", "128", "256", "512", "1024", "2048", "4096"],
          defaultValue: "64",
          validation: { required: "Field required" }, 
          exportType: "number",
        },
        { 
          id: "matrix_size", 
          label: "Matrix Size", //TODO: Does this have a unit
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
