Ext.define('PVE.qemu.HardwareView', {
    extend: 'Proxmox.grid.PendingObjectGrid',
    alias: ['widget.PVE.qemu.HardwareView'],

    onlineHelp: 'qm_virtual_machines_settings',

    renderKey: function (key, metaData, rec, rowIndex, colIndex, store) {
        var me = this;
        var rows = me.rows;
        var rowdef = rows[key] || {};
        var iconCls = rowdef.iconCls;
        var icon = '';
        var txt = rowdef.header || key;

        metaData.tdAttr = 'valign=middle';

        if (rowdef.isOnStorageBus) {
            let value = me.getObjectValue(key, '', false);
            if (value === '') {
                value = me.getObjectValue(key, '', true);
            }
            if (value.match(/vm-.*-cloudinit/)) {
                iconCls = 'cloud';
                txt = rowdef.cloudheader;
            } else if (value.match(/media=cdrom/)) {
                metaData.tdCls = 'pve-itype-icon-cdrom';
                return rowdef.cdheader;
            }
        }

        if (rowdef.tdCls) {
            metaData.tdCls = rowdef.tdCls;
        } else if (iconCls) {
            icon = "<i class='pve-grid-fa fa fa-fw fa-" + iconCls + "'></i>";
            metaData.tdCls += ' pve-itype-fa';
        }

        // only return icons in grid but not remove dialog
        if (rowIndex !== undefined) {
            return icon + txt;
        } else {
            return txt;
        }
    },

    initComponent: function () {
        var me = this;

        const { node: nodename, vmid } = me.pveSelNode.data;
        if (!nodename) {
            throw 'no node name specified';
        } else if (!vmid) {
            throw 'no VM ID specified';
        }

        const caps = Ext.state.Manager.get('GuiCap');
        const diskCap = caps.vms['VM.Config.Disk'];
        const cdromCap = caps.vms['VM.Config.CDROM'];

        let isCloudInitKey = (v) => v && v.toString().match(/vm-.*-cloudinit/);

        const nodeInfo = PVE.data.ResourceStore.getNodes().find((node) => node.node === nodename);
        // only s390x guests run on s390x nodes
        const isS390x = PVE.qemu.Architecture.getNodeArchitecture(nodename) === 's390x';
        let s390xMachines = [];
        if (isS390x) {
            PVE.qemu.Architecture.loadS390xMachines(nodename, (list) => {
                s390xMachines = list;
                // the machine row shows the description of the machine type
                if (me.rendered && !me.destroyed) {
                    me.getView().refresh();
                }
            });
        }
        let processorEditor = {
            xtype: 'pveQemuProcessorEdit',
            cgroupMode: nodeInfo['cgroup-mode'],
        };

        let rows = {
            arch: {
                header: gettext('vCPU Architecture'),
                tdCls: 'pve-itype-icon-cpu',
                never_delete: true,
                renderer: PVE.qemu.Architecture.render_vcpu_architecture,
            },
            memory: {
                header: gettext('Memory'),
                editor: caps.vms['VM.Config.Memory'] ? 'PVE.qemu.MemoryEdit' : undefined,
                never_delete: true,
                defaultValue: '512',
                tdCls: 'pve-itype-icon-memory',
                group: 2,
                multiKey: ['memory', 'balloon', 'shares', 'allow-ksm'],
                renderer: function (value, metaData, record, ri, ci, store, pending) {
                    var res = '';

                    var max = me.getObjectValue('memory', 512, pending);
                    var balloon = me.getObjectValue('balloon', undefined, pending);
                    var shares = me.getObjectValue('shares', undefined, pending);

                    res = Proxmox.Utils.format_size(max * 1024 * 1024);

                    if (balloon !== undefined && balloon > 0) {
                        res = Proxmox.Utils.format_size(balloon * 1024 * 1024) + '/' + res;

                        if (shares) {
                            res += ' [shares=' + shares + ']';
                        }
                    } else if (balloon === 0) {
                        res += ' [balloon=0]';
                    }

                    let allowKsm = me.getObjectValue('allow-ksm', undefined, pending);
                    if (allowKsm !== undefined) {
                        res += ' [allow-ksm=' + allowKsm + ']';
                    }

                    return res;
                },
            },
            sockets: {
                header: gettext('Processors'),
                never_delete: true,
                editor:
                    caps.vms['VM.Config.CPU'] || caps.vms['VM.Config.HWType']
                        ? processorEditor
                        : undefined,
                tdCls: 'pve-itype-icon-cpu',
                group: 3,
                defaultValue: '1',
                multiKey: [
                    'sockets',
                    'cpu',
                    'cores',
                    'numa',
                    'vcpus',
                    'cpulimit',
                    'cpuunits',
                    'affinity',
                ],
                renderer: function (value, metaData, record, rowIndex, colIndex, store, pending) {
                    var sockets = me.getObjectValue('sockets', 1, pending);
                    var model = me.getObjectValue('cpu', undefined, pending);
                    var cores = me.getObjectValue('cores', 1, pending);
                    var numa = me.getObjectValue('numa', undefined, pending);
                    var vcpus = me.getObjectValue('vcpus', undefined, pending);
                    var cpulimit = me.getObjectValue('cpulimit', undefined, pending);
                    var cpuunits = me.getObjectValue('cpuunits', undefined, pending);
                    var cpuaffinity = me.getObjectValue('affinity', undefined, pending);

                    let res = Ext.String.format(
                        '{0} ({1} sockets, {2} cores)',
                        sockets * cores,
                        sockets,
                        cores,
                    );

                    if (model) {
                        res += ' [' + model + ']';
                    }
                    if (numa) {
                        res += ' [numa=' + numa + ']';
                    }
                    if (vcpus) {
                        res += ' [vcpus=' + vcpus + ']';
                    }
                    if (cpulimit) {
                        res += ' [cpulimit=' + cpulimit + ']';
                    }
                    if (cpuunits) {
                        res += ' [cpuunits=' + cpuunits + ']';
                    }
                    if (cpuaffinity) {
                        res += ' [cpuaffinity=' + cpuaffinity + ']';
                    }

                    return res;
                },
            },
            bios: {
                header: 'BIOS',
                group: 4,
                never_delete: true,
                editor: caps.vms['VM.Config.Options'] ? 'PVE.qemu.BiosEdit' : undefined,
                defaultValue: '',
                iconCls: 'microchip',
                renderer: PVE.Utils.render_qemu_bios,
            },
            vga: {
                header: gettext('Display'),
                editor: caps.vms['VM.Config.HWType'] ? 'PVE.qemu.DisplayEdit' : undefined,
                never_delete: true,
                iconCls: 'desktop',
                group: 5,
                defaultValue: '',
                renderer: PVE.Utils.render_kvm_vga_driver,
            },
            machine: {
                header: gettext('Machine'),
                editor: caps.vms['VM.Config.HWType'] ? 'PVE.qemu.MachineEdit' : undefined,
                iconCls: 'cogs',
                never_delete: true,
                group: 6,
                defaultValue: '',
                renderer: function (value, metaData, record, rowIndex, colIndex, store, pending) {
                    let ostype = me.getObjectValue('ostype', undefined, pending);
                    let arch = PVE.qemu.Architecture.getGuestArchitecture(
                        me.getObjectValue('arch'),
                        nodename,
                    );
                    if (isS390x) {
                        return PVE.qemu.Architecture.renderS390xMachineConfig(value, s390xMachines);
                    }
                    let machineConf = PVE.Parser.parsePropertyString(value, 'type');
                    let machineType = machineConf.type;
                    if (
                        PVE.Utils.is_windows(ostype) &&
                        (!machineType || machineType === 'pc' || machineType === 'q35')
                    ) {
                        // 'meta' is read-only, a pending change of it is never applied
                        let meta = me.getObjectValue('meta');
                        let creationQemu;
                        if (meta) {
                            creationQemu = PVE.Parser.parsePropertyString(meta)['creation-qemu'];
                        }

                        machineType = machineType === 'q35' ? 'q35' : '__default__';
                        let displayMachine = PVE.Utils.qemu_implicit_machine_version(
                            machineType,
                            creationQemu,
                            arch,
                        );

                        let displayValue = displayMachine + ' ' + gettext('(implicit)');
                        if (machineConf.viommu) {
                            displayValue += ', viommu=' + machineConf.viommu;
                        }

                        return displayValue;
                    }
                    return PVE.Utils.render_qemu_machine(value, arch);
                },
            },
            scsihw: {
                header: gettext('SCSI Controller'),
                iconCls: 'database',
                editor: caps.vms['VM.Config.Options'] ? 'PVE.qemu.ScsiHwEdit' : undefined,
                renderer: PVE.Utils.render_scsihw,
                group: 7,
                never_delete: true,
                defaultValue: '',
            },
            vmstate: {
                header: gettext('Hibernation VM State'),
                iconCls: 'download',
                del_extra_msg: gettext('The saved VM state will be permanently lost.'),
                group: 100,
            },
            cores: {
                visible: false,
            },
            cpu: {
                visible: false,
            },
            numa: {
                visible: false,
            },
            'allow-ksm': {
                visible: false,
            },
            balloon: {
                visible: false,
            },
            hotplug: {
                visible: false,
            },
            vcpus: {
                visible: false,
            },
            cpuunits: {
                visible: false,
            },
            cpulimit: {
                visible: false,
            },
            shares: {
                visible: false,
            },
            ostype: {
                visible: false,
            },
            meta: {
                visible: false,
            },
            affinity: {
                visible: false,
            },
        };

        // the DASDs of s390x VMs
        let dasdHeaders = {
            fba: gettext('FBA DASD'),
            ckd: gettext('CKD DASD'),
        };
        PVE.Utils.forEachBus(undefined, function (type, id) {
            let confid = type + id;
            rows[confid] = {
                group: 10,
                iconCls: 'hdd-o',
                editor: 'PVE.qemu.HDEdit',
                isOnStorageBus: true,
                header: (dasdHeaders[type] ?? gettext('Hard Disk')) + ' (' + confid + ')',
                cdheader: gettext('CD/DVD Drive') + ' (' + confid + ')',
                cloudheader: gettext('CloudInit Drive') + ' (' + confid + ')',
                renderer: dasdHeaders[type]
                    ? (value) => PVE.qemu.DASDFields.renderDASD(confid, value)
                    : Ext.htmlEncode,
            };
        });
        for (let i = 0; i < PVE.Utils.hardware_counts.net; i++) {
            let confid = 'net' + i.toString();
            rows[confid] = {
                group: 15,
                order: i,
                iconCls: 'exchange',
                editor: caps.vms['VM.Config.Network'] ? 'PVE.qemu.NetworkEdit' : undefined,
                never_delete: !caps.vms['VM.Config.Network'],
                header: gettext('Network Device') + ' (' + confid + ')',
                // s390x: qeth adapters address first, like the other CCW devices
                renderer: isS390x ? PVE.qemu.Architecture.renderS390xNetwork : undefined,
            };
        }
        rows.efidisk0 = {
            group: 20,
            iconCls: 'hdd-o',
            editor: null,
            never_delete: !caps.vms['VM.Config.Disk'],
            header: gettext('EFI Disk'),
            renderer: Ext.htmlEncode,
        };
        rows.tpmstate0 = {
            group: 22,
            iconCls: 'hdd-o',
            editor: null,
            never_delete: !caps.vms['VM.Config.Disk'],
            header: gettext('TPM State'),
            renderer: Ext.htmlEncode,
        };
        for (let i = 0; i < PVE.Utils.hardware_counts.usb; i++) {
            let confid = 'usb' + i.toString();
            rows[confid] = {
                group: 25,
                order: i,
                iconCls: 'usb',
                editor:
                    caps.nodes['Sys.Console'] || caps.mapping['Mapping.Use']
                        ? 'PVE.qemu.USBEdit'
                        : undefined,
                never_delete: !caps.nodes['Sys.Console'] && !caps.mapping['Mapping.Use'],
                header: gettext('USB Device') + ' (' + confid + ')',
            };
        }
        for (let i = 0; i < PVE.Utils.hardware_counts.hostpci; i++) {
            let confid = 'hostpci' + i.toString();
            rows[confid] = {
                group: 30,
                order: i,
                tdCls: 'pve-itype-icon-pci',
                never_delete: !caps.nodes['Sys.Console'] && !caps.mapping['Mapping.Use'],
                editor:
                    caps.nodes['Sys.Console'] || caps.mapping['Mapping.Use']
                        ? 'PVE.qemu.PCIEdit'
                        : undefined,
                header: gettext('PCI Device') + ' (' + confid + ')',
            };
        }
        for (let i = 0; i < PVE.Utils.hardware_counts.serial; i++) {
            let confid = 'serial' + i.toString();
            rows[confid] = {
                group: 35,
                order: i,
                tdCls: 'pve-itype-icon-serial',
                never_delete: !caps.nodes['Sys.Console'],
                header: gettext('Serial Port') + ' (' + confid + ')',
            };
        }
        // install media of s390x VMs
        // the state of the tape drives of the running VM, from its status
        let tapeStatus = {};
        for (let i = 0; i < PVE.qemu.S390xMedia.maxTapes; i++) {
            let confid = `tape${i}`;
            rows[confid] = {
                group: 12,
                order: i,
                iconCls: 'film',
                editor: cdromCap ? 'PVE.qemu.TapeEdit' : undefined,
                never_delete: !cdromCap,
                header: gettext('Tape Drive') + ` (${confid})`,
                renderer: (value) =>
                    PVE.qemu.S390xTape.renderDrive(value, confid, tapeStatus[confid]),
            };
        }
        rows.netboot = {
            group: 13,
            iconCls: 'cloud-download',
            editor: cdromCap ? 'PVE.qemu.NetbootEdit' : undefined,
            never_delete: !cdromCap,
            header: gettext('Network Boot'),
            renderer: PVE.qemu.S390xMedia.renderNetboot,
        };
        rows['netboot-cmdline'] = {
            visible: false,
        };

        // s390x has no BIOS choice, display, SCSI controller choice, EFI disk or TPM, and only
        // runs s390x guests: no foreign vCPU architecture, whatever the config says
        if (isS390x) {
            for (const key of ['bios', 'vga', 'scsihw', 'efidisk0', 'tpmstate0', 'arch']) {
                rows[key] = { visible: false };
            }
        }

        for (let i = 0; i < PVE.Utils.hardware_counts.terminal; i++) {
            let confid = 'terminal' + i.toString();
            rows[confid] = {
                group: 37, // by device number, see sorterFn
                iconCls: 'terminal',
                editor: caps.vms['VM.Config.HWType'] ? 'PVE.qemu.TerminalEdit' : undefined,
                never_delete: !caps.vms['VM.Config.HWType'],
                header: gettext('3270 Terminal') + ' (' + confid + ')',
                renderer: PVE.qemu.Architecture.renderTerminal,
            };
        }
        // the integrated (SCLP) 3270 console of mainframe OSes: its model, next to the 3270
        // terminals (see the OS type rule below)
        let sclp3270ModelKey = PVE.qemu.Architecture.sclp3270ModelKey;
        rows[sclp3270ModelKey] = {
            group: 36,
            iconCls: 'terminal',
            header: gettext('SCLP 3270 Console'),
            required: true,
            visible: false,
            defaultValue: '',
            never_delete: true,
            renderer: PVE.qemu.Architecture.renderSclp3270Model,
            editor: caps.vms['VM.Config.HWType']
                ? {
                      xtype: 'proxmoxWindowEdit',
                      subject: gettext('SCLP 3270 Console'),
                      width: 400,
                      items: [
                          {
                              xtype: 'proxmoxKVComboBox',
                              name: sclp3270ModelKey,
                              fieldLabel: gettext('Model'),
                              value: '__default__',
                              deleteEmpty: true,
                              comboItems: [
                                  [
                                      '__default__',
                                      PVE.qemu.Architecture.renderSclp3270Model(undefined),
                                  ],
                                  ...PVE.qemu.Architecture.terminalModels,
                              ],
                          },
                          {
                              xtype: 'displayfield',
                              userCls: 'pmx-hint',
                              value: gettext(
                                  'The 3270 model of the integrated console of the operating system. Applies at the next start.',
                              ),
                          },
                      ],
                  }
                : undefined,
        };
        rows.audio0 = {
            group: 40,
            iconCls: 'volume-up',
            editor: caps.vms['VM.Config.HWType'] ? 'PVE.qemu.AudioEdit' : undefined,
            never_delete: !caps.vms['VM.Config.HWType'],
            header: gettext('Audio Device'),
        };
        for (let i = 0; i < 256; i++) {
            rows['unused' + i.toString()] = {
                group: 99,
                order: i,
                iconCls: 'hdd-o',
                del_extra_msg: gettext('This will permanently erase all data.'),
                editor: caps.vms['VM.Config.Disk'] ? 'PVE.qemu.HDEdit' : undefined,
                header: gettext('Unused Disk') + ' ' + i.toString(),
                renderer: Ext.htmlEncode,
            };
        }
        rows.rng0 = {
            group: 45,
            tdCls: 'pve-itype-icon-die',
            editor:
                caps.vms['VM.Config.HWType'] || caps.mapping['Mapping.Use']
                    ? 'PVE.qemu.RNGEdit'
                    : undefined,
            never_delete: !caps.vms['VM.Config.HWType'] && !caps.mapping['Mapping.Use'],
            header: gettext('VirtIO RNG'),
        };
        for (let i = 0; i < PVE.Utils.hardware_counts.virtiofs; i++) {
            let confid = 'virtiofs' + i.toString();
            rows[confid] = {
                group: 50,
                order: i,
                iconCls: 'folder',
                editor: 'PVE.qemu.VirtiofsEdit',
                header: gettext('Virtiofs') + ' (' + confid + ')',
            };
        }
        // s390x: the shared folder of type 'SCLP file access'
        rows.sclpfile = {
            group: 50,
            order: PVE.Utils.hardware_counts.virtiofs,
            iconCls: 'folder',
            editor: caps.vms['VM.Config.Disk'] ? 'PVE.qemu.SharedFolderEdit' : undefined,
            never_delete: !caps.vms['VM.Config.Disk'],
            header: PVE.qemu.SharedFolder.sclpFileHeader(),
            renderer: PVE.qemu.SharedFolder.renderSclpFile,
        };

        // the device number of a disk (devno=) or 3270 terminal (its first property) row
        let devnoOfRow = function (group, rec) {
            let value = rec.data.value ?? rec.data.pending ?? '';
            return group === 37
                ? PVE.Parser.parsePropertyString(value, 'devno').devno
                : PVE.qemu.Architecture.getDriveDevno(value);
        };

        var sorterFn = function (rec1, rec2) {
            var v1 = rec1.data.key;
            var v2 = rec2.data.key;
            var g1 = rows[v1].group || 0;
            var g2 = rows[v2].group || 0;
            var order1 = rows[v1].order || 0;
            var order2 = rows[v2].order || 0;

            if (g1 - g2 !== 0) {
                return g1 - g2;
            }

            if (order1 - order2 !== 0) {
                return order1 - order2;
            }

            // s390x: DASDs and 3270 terminals by device number, then the others by bus and
            // index (ckd2 before ckd10)
            if (g1 === 10 || g1 === 37) {
                let byDevno = PVE.qemu.Architecture.compareDevnos(
                    devnoOfRow(g1, rec1),
                    devnoOfRow(g2, rec2),
                );
                if (byDevno !== 0) {
                    return byDevno;
                }
                let [, bus1, index1] = v1.match(/^(\D+)(\d+)$/) ?? [];
                let [, bus2, index2] = v2.match(/^(\D+)(\d+)$/) ?? [];
                if (bus1 && bus1 === bus2) {
                    return parseInt(index1, 10) - parseInt(index2, 10);
                }
            }

            if (v1 > v2) {
                return 1;
            } else if (v1 < v2) {
                return -1;
            } else {
                return 0;
            }
        };

        let baseurl = `nodes/${nodename}/qemu/${vmid}/config`;

        let sm = Ext.create('Ext.selection.RowModel', {});

        let run_editor = function () {
            let rec = sm.getSelection()[0];
            if (!rec || !rows[rec.data.key]?.editor) {
                return;
            }
            let rowdef = rows[rec.data.key];
            let editor = rowdef.editor;

            if (rowdef.isOnStorageBus) {
                let value = me.getObjectValue(rec.data.key, '', true);
                if (isCloudInitKey(value)) {
                    return;
                } else if (value.match(/media=cdrom/)) {
                    editor = 'PVE.qemu.CDEdit';
                } else if (!diskCap) {
                    return;
                }
            }

            let commonOpts = {
                autoShow: true,
                pveSelNode: me.pveSelNode,
                confid: rec.data.key,
                url: `/api2/extjs/${baseurl}`,
                arch: PVE.qemu.Architecture.getGuestArchitecture(
                    me.getObjectValue('arch'),
                    nodename,
                ),
                listeners: {
                    destroy: () => me.reload(),
                },
            };

            if (Ext.isString(editor)) {
                Ext.create(editor, commonOpts);
            } else {
                let win = Ext.createWidget(
                    rowdef.editor.xtype,
                    Ext.apply(commonOpts, rowdef.editor),
                );
                win.load();
            }
        };

        let edit_btn = new Proxmox.button.AltText({
            text: gettext('Edit'),
            defaultText: gettext('Edit'),
            altText: gettext('Attach'),
            selModel: sm,
            disabled: true,
            handler: run_editor,
        });

        let runEfiEnroll = function () {
            let rec = sm.getSelection()[0];
            if (!rec) {
                return;
            }

            let efidisk = PVE.Parser.parsePropertyString(rec.data.value, 'file');
            efidisk['ms-cert'] = '2023k';

            let params = {};
            params[rec.data.key] = PVE.Parser.printPropertyString(efidisk);
            Proxmox.Utils.API2Request({
                url: `/api2/extjs/${baseurl}`,
                waitMsgTarget: me,
                method: 'POST',
                params: params,
                callback: () => me.reload(),
                failure: (response) => Ext.Msg.alert('Error', response.htmlStatus),
                success: function (response, options) {
                    if (response.result.data !== null) {
                        Ext.create('Proxmox.window.TaskProgress', {
                            autoShow: true,
                            upid: response.result.data,
                            listeners: {
                                destroy: () => me.reload(),
                            },
                        });
                    }
                },
            });
        };

        let move_menuitem = new Ext.menu.Item({
            text: gettext('Move Storage'),
            tooltip: gettext('Move disk to another storage'),
            iconCls: 'fa fa-database',
            selModel: sm,
            handler: () => {
                let rec = sm.getSelection()[0];
                if (!rec) {
                    return;
                }
                Ext.create('PVE.window.HDMove', {
                    autoShow: true,
                    disk: rec.data.key,
                    nodename: nodename,
                    vmid: vmid,
                    type: 'qemu',
                    listeners: {
                        destroy: () => me.reload(),
                    },
                });
            },
        });

        let reassign_menuitem = new Ext.menu.Item({
            text: gettext('Reassign Owner'),
            tooltip: gettext('Reassign disk to another VM'),
            iconCls: 'fa fa-desktop',
            selModel: sm,
            handler: () => {
                let rec = sm.getSelection()[0];
                if (!rec) {
                    return;
                }

                Ext.create('PVE.window.GuestDiskReassign', {
                    autoShow: true,
                    disk: rec.data.key,
                    nodename: nodename,
                    vmid: vmid,
                    type: 'qemu',
                    listeners: {
                        destroy: () => me.reload(),
                    },
                });
            },
        });

        let resize_menuitem = new Ext.menu.Item({
            text: gettext('Resize'),
            iconCls: 'fa fa-plus',
            selModel: sm,
            handler: () => {
                let rec = sm.getSelection()[0];
                if (!rec) {
                    return;
                }
                Ext.create('PVE.window.HDResize', {
                    autoShow: true,
                    disk: rec.data.key,
                    nodename: nodename,
                    vmid: vmid,
                    listeners: {
                        destroy: () => me.reload(),
                    },
                });
            },
        });

        const efiEnrollMsg =
            gettext(
                'Enroll the UEFI 2023 certificates from Microsoft required for secure boot update.',
            ) +
            '<br>' +
            gettext('This is also needed for secure boot update for common Linux distributions.') +
            '<br>' +
            '<br>' +
            gettext('For Windows with BitLocker, run the following command inside Powershell:') +
            '<br><code>manage-bde -protectors -disable &lt;drive&gt;</code><br>' +
            Ext.String.format(
                // TRANSLATORS: for a shell command: "placeholder could be 'concrete value'"
                gettext("For example, {0} could be '{1}'."),
                '<code>&lt;drive&gt;</code>',
                '<code>C:</code>',
            ) +
            '<br>' +
            gettext('This is required for each drive with BitLocker before proceeding!') +
            '<br>' +
            gettext(
                'Otherwise, you will be prompted for the BitLocker recovery key on the next boot!',
            );
        let efiEnrollMenuItem = new Ext.menu.Item({
            text: gettext('Enroll Updated Certificates'),
            iconCls: 'fa fa-refresh',
            selModel: sm,
            disabled: true,
            hidden: true,
            handler: () => {
                Ext.Msg.show({
                    title: gettext('Confirm'),
                    icon: Ext.Msg.QUESTION,
                    message: efiEnrollMsg,
                    buttons: Ext.Msg.YESNO,
                    callback: function (btn) {
                        if (btn !== 'yes') {
                            return;
                        }
                        runEfiEnroll();
                    },
                });
            },
        });

        let diskaction_btn = new Proxmox.button.Button({
            text: gettext('Disk Action'),
            disabled: true,
            menu: {
                // s390x VMs have no EFI disk
                items: [
                    move_menuitem,
                    reassign_menuitem,
                    resize_menuitem,
                    ...(isS390x ? [] : [efiEnrollMenuItem]),
                ],
            },
        });

        let remove_btn = new Proxmox.button.AltText({
            text: gettext('Remove'),
            defaultText: gettext('Remove'),
            altText: gettext('Detach'),
            selModel: sm,
            disabled: true,
            dangerous: true,
            RESTMethod: 'PUT',
            confirmMsg: function (rec) {
                let warn = gettext('Are you sure you want to remove entry {0}');
                if (this.text === this.altText) {
                    warn = gettext('Are you sure you want to detach entry {0}');
                }
                let rendered = me.renderKey(rec.data.key, {}, rec);
                let msg = Ext.String.format(warn, `'${rendered}'`);

                if (rows[rec.data.key].del_extra_msg) {
                    msg += '<br>' + rows[rec.data.key].del_extra_msg;
                }
                return msg;
            },
            handler: function (btn, e, rec) {
                let params = { delete: rec.data.key };
                if (btn.RESTMethod === 'POST') {
                    params.background_delay = 5;
                }
                Proxmox.Utils.API2Request({
                    url: '/api2/extjs/' + baseurl,
                    waitMsgTarget: me,
                    method: btn.RESTMethod,
                    params: params,
                    callback: () => me.reload(),
                    failure: (response) => Ext.Msg.alert('Error', response.htmlStatus),
                    success: function (response, options) {
                        if (btn.RESTMethod === 'POST' && response.result.data !== null) {
                            Ext.create('Proxmox.window.TaskProgress', {
                                autoShow: true,
                                upid: response.result.data,
                                listeners: {
                                    destroy: () => me.reload(),
                                },
                            });
                        }
                    },
                });
            },
        });

        let revert_btn = new PVE.button.PendingRevert({
            apiurl: '/api2/extjs/' + baseurl,
        });

        // s390x: load and unload the tape of a tape drive, also while the VM runs
        let selectedTape = () => {
            let rec = sm.getSelection()[0];
            if (!rec?.data.key.match(/^tape\d+$/)) {
                return undefined;
            }
            // the pending value, which a running VM gets with the next medium change
            return { confid: rec.data.key, value: me.getObjectValue(rec.data.key, '', true) };
        };
        let tapeLoaded = (value) =>
            !!value && PVE.Parser.parsePropertyString(value, 'file').file !== 'none';
        let tape_btn = new Ext.button.Button({
            text: gettext('Tape'),
            iconCls: 'fa fa-film',
            hidden: !isS390x,
            disabled: true,
            menu: {
                items: [
                    {
                        text: gettext('Load tape') + '…',
                        itemId: 'loadTape',
                        iconCls: 'fa fa-fw fa-sign-in',
                        handler: () => {
                            let tape = selectedTape();
                            if (!tape) {
                                return;
                            }
                            Ext.create('PVE.qemu.TapeLoad', {
                                autoShow: true,
                                pveSelNode: me.pveSelNode,
                                url: `/api2/extjs/${baseurl}`,
                                confid: tape.confid,
                                value: tape.value,
                                status: tapeStatus[tape.confid],
                                listeners: {
                                    destroy: () => me.reload(),
                                },
                            });
                        },
                    },
                    {
                        text: gettext('Unload tape'),
                        itemId: 'unloadTape',
                        iconCls: 'fa fa-fw fa-eject',
                        handler: () => {
                            let tape = selectedTape();
                            if (!tape) {
                                return;
                            }
                            PVE.qemu.S390xTapeActions.unload({
                                url: `/${baseurl}`,
                                ...tape,
                                callback: () => me.reload(),
                            });
                        },
                    },
                ],
            },
        });

        let efidisk_menuitem = Ext.create('Ext.menu.Item', {
            text: gettext('EFI Disk'),
            iconCls: 'fa fa-fw fa-hdd-o black',
            hidden: isS390x,
            disabled: !caps.vms['VM.Config.Disk'],
            handler: function () {
                let { data: bios } = me.rstore.getData().map.bios || {};

                Ext.create('PVE.qemu.EFIDiskEdit', {
                    autoShow: true,
                    url: '/api2/extjs/' + baseurl,
                    pveSelNode: me.pveSelNode,
                    usesEFI: bios?.value === 'ovmf' || bios?.pending === 'ovmf',
                    listeners: {
                        destroy: () => me.reload(),
                    },
                });
            },
        });

        let counts = {};
        let isAtLimit = (type) => counts[type] >= PVE.Utils.hardware_counts[type];
        let isAtUsbLimit = () => {
            let ostype = me.getObjectValue('ostype');
            let machine = me.getObjectValue('machine');
            return counts.usb >= PVE.Utils.get_max_usb_count(ostype, machine);
        };

        let set_button_status = function () {
            let selection_model = me.getSelectionModel();
            let rec = selection_model.getSelection()[0];

            counts = {}; // en/disable hardwarebuttons
            let hasCloudInit = false;
            me.rstore.getData().items.forEach(function ({ id, data }) {
                if (!hasCloudInit && (isCloudInitKey(data.value) || isCloudInitKey(data.pending))) {
                    hasCloudInit = true;
                    return;
                }

                let match = id.match(/^([^\d]+)\d+$/);
                if (match && PVE.Utils.hardware_counts[match[1]] !== undefined) {
                    let type = match[1];
                    counts[type] = (counts[type] || 0) + 1;
                }
            });

            // heuristic only for disabling some stuff, the backend has the final word.
            const noVMConfigHWTypePerm = !caps.vms['VM.Config.HWType'];
            const noVMConfigNetPerm = !caps.vms['VM.Config.Network'];
            const noVMConfigDiskPerm = !caps.vms['VM.Config.Disk'];
            const noVMConfigCDROMPerm = !caps.vms['VM.Config.CDROM'];
            const noVMConfigCloudinitPerm = !caps.vms['VM.Config.Cloudinit'];
            const noVMConfigOptionsPerm = !caps.vms['VM.Config.Options'];

            me.down('#addUsb').setDisabled(noVMConfigHWTypePerm || isAtUsbLimit());
            me.down('#addPci').setDisabled(noVMConfigHWTypePerm || isAtLimit('hostpci'));
            me.down('#addAudio').setDisabled(noVMConfigHWTypePerm || isAtLimit('audio'));
            me.down('#addSerial').setDisabled(noVMConfigHWTypePerm || isAtLimit('serial'));
            me.down('#addTerminal').setDisabled(noVMConfigHWTypePerm || isAtLimit('terminal'));
            me.down('#addNet').setDisabled(noVMConfigNetPerm || isAtLimit('net'));
            me.down('#addRng').setDisabled(noVMConfigHWTypePerm || isAtLimit('rng'));
            efidisk_menuitem.setDisabled(noVMConfigDiskPerm || isAtLimit('efidisk'));
            me.down('#addTpmState').setDisabled(noVMConfigDiskPerm || isAtLimit('tpmstate'));
            me.down('#addVirtiofs').setDisabled(noVMConfigOptionsPerm || isAtLimit('virtiofs'));
            me.down('#addCloudinitDrive').setDisabled(
                noVMConfigCDROMPerm || noVMConfigCloudinitPerm || hasCloudInit,
            );
            if (isS390x) {
                // CD/DVD drives only exist on the virtio machine
                let machine = me.getObjectValue('machine', undefined, true);
                let cdAllowed =
                    PVE.qemu.Architecture.getS390xMachineClass(machine, s390xMachines) === 'virtio';
                me.down('#addCdrom').setHidden(!cdAllowed);
                me.down('#addTape').setDisabled(noVMConfigCDROMPerm || isAtLimit('tape'));
                me.down('#addNetboot').setDisabled(
                    noVMConfigCDROMPerm || !!me.getObjectValue('netboot', undefined, true),
                );
                // one shared folder of type 'SCLP file access' per VM, the only type so far
                me.down('#addSharedFolder').setDisabled(
                    !caps.vms['VM.Config.Disk'] || !!me.getObjectValue('sclpfile', undefined, true),
                );
                // OS-type rules: cloud-init, the VirtIO consoles (serial ports) and the VirtIO
                // RNG are for Linux guests only, whatever the machine class
                let ostype = me.getObjectValue('ostype', undefined, true);
                let linux = PVE.qemu.Architecture.isS390xLinux(ostype);
                me.down('#addCloudinitDrive').setHidden(!linux);
                let virtio = PVE.qemu.Architecture.hasS390xVirtioDrivers(ostype);
                me.down('#addSerial').setHidden(!virtio);
                me.down('#addRng').setHidden(!virtio);
            }

            // s390x: only the VirtIO disks and network devices can be hot-plugged, the
            // mainframe devices (DASD, tape, qeth, 3270 terminals) change at the next start
            if (isS390x) {
                let anyPending = me.rstore
                    .getData()
                    .items.some(({ id }) => rows[id] && me.hasPendingChanges(id));
                me.down('#s390xPendingHint').setHidden(!(anyPending && me.pveSelNode.data.running));
            }

            if (!rec) {
                remove_btn.disable();
                edit_btn.disable();
                diskaction_btn.disable();
                revert_btn.disable();
                tape_btn.disable();
                return;
            }
            const { key, value } = rec.data;
            const row = rows[key];

            const deleted = !!rec.data.delete;
            const pending = deleted || me.hasPendingChanges(key);
            const isRunning = me.pveSelNode.data.running;

            const isCloudInit = isCloudInitKey(value);
            const isCDRom = value && !!value.toString().match(/media=cdrom/);

            const isUnusedDisk = key.match(/^unused\d+/);
            const isUsedDisk = !isUnusedDisk && row.isOnStorageBus && !isCDRom;
            const isDisk = isUnusedDisk || isUsedDisk;
            const isEfi = key === 'efidisk0';
            const tpmMoveable = key === 'tpmstate0' && !isRunning;

            let cannotDelete = deleted || row.never_delete;
            cannotDelete ||= isCDRom && !cdromCap;
            cannotDelete ||= isDisk && !diskCap;
            cannotDelete ||= isCloudInit && noVMConfigCloudinitPerm;
            remove_btn.setDisabled(cannotDelete);

            remove_btn.setText(
                isUsedDisk && !isCloudInit ? remove_btn.altText : remove_btn.defaultText,
            );
            remove_btn.RESTMethod = isUnusedDisk || (isDisk && isRunning) ? 'POST' : 'PUT';

            let suggestEfiEnroll = false;
            if (isEfi) {
                let drive = PVE.Parser.parsePropertyString(value, 'file');
                suggestEfiEnroll =
                    !pending &&
                    PVE.Parser.parseBoolean(drive['pre-enrolled-keys'], false) &&
                    drive['ms-cert'] !== '2023k';
            }
            efiEnrollMenuItem.setDisabled(!suggestEfiEnroll);
            efiEnrollMenuItem.setHidden(!isEfi);

            edit_btn.setDisabled(
                deleted ||
                    !row.editor ||
                    isCloudInit ||
                    (isCDRom && !cdromCap) ||
                    (isDisk && !diskCap),
            );

            edit_btn.setText(
                isUnusedDisk && !isCloudInit ? edit_btn.altText : edit_btn.defaultText,
            );

            diskaction_btn.setDisabled(
                pending || !diskCap || isCloudInit || !(isDisk || isEfi || tpmMoveable),
            );
            reassign_menuitem.setDisabled(pending || isEfi || tpmMoveable);
            // the guest formats a CKD volume for its geometry, it cannot grow (s390x)
            const isCKD = !!key.match(/^ckd\d+$/);
            resize_menuitem.setDisabled(pending || !isUsedDisk || isCKD);
            resize_menuitem.setTooltip(isCKD ? gettext('CKD volumes cannot be resized') : '');

            revert_btn.setDisabled(!pending);

            let tape = selectedTape();
            tape_btn.setDisabled(!tape || deleted || !cdromCap);
            if (tape) {
                tape_btn.down('#unloadTape').setDisabled(!tapeLoaded(tape.value));
            }
        };

        let editorFactory = (classPath, extraOptions) => {
            extraOptions = extraOptions || {};
            return () =>
                Ext.create(`PVE.qemu.${classPath}`, {
                    autoShow: true,
                    url: `/api2/extjs/${baseurl}`,
                    pveSelNode: me.pveSelNode,
                    listeners: {
                        destroy: () => me.reload(),
                    },
                    isAdd: true,
                    isCreate: true,
                    ...extraOptions,
                });
        };

        Ext.apply(me, {
            url: `/api2/json/nodes/${nodename}/qemu/${vmid}/pending`,
            interval: 5000,
            selModel: sm,
            run_editor: run_editor,
            tbar: [
                {
                    text: gettext('Add'),
                    menu: new Ext.menu.Menu({
                        cls: 'pve-add-hw-menu',
                        items: [
                            {
                                text: gettext('Hard Disk'),
                                iconCls: 'fa fa-fw fa-hdd-o black',
                                disabled: !caps.vms['VM.Config.Disk'],
                                handler: editorFactory('HDEdit'),
                            },
                            {
                                text: gettext('Import Hard Disk'),
                                iconCls: 'fa fa-fw fa-cloud-download',
                                disabled: !caps.vms['VM.Config.Disk'],
                                handler: editorFactory('HDEdit', { importDisk: true }),
                            },
                            {
                                text: gettext('CD/DVD Drive'),
                                itemId: 'addCdrom',
                                iconCls: 'pve-itype-icon-cdrom',
                                disabled: !caps.vms['VM.Config.CDROM'],
                                handler: editorFactory('CDEdit'),
                            },
                            {
                                text: gettext('Tape Drive'),
                                itemId: 'addTape',
                                iconCls: 'fa fa-fw fa-film black',
                                hidden: !isS390x,
                                disabled: !caps.vms['VM.Config.CDROM'],
                                handler: editorFactory('TapeEdit'),
                            },
                            {
                                text: gettext('Network Boot'),
                                itemId: 'addNetboot',
                                iconCls: 'fa fa-fw fa-cloud-download black',
                                hidden: !isS390x,
                                disabled: !caps.vms['VM.Config.CDROM'],
                                handler: editorFactory('NetbootEdit'),
                            },
                            {
                                text: gettext('Network Device'),
                                itemId: 'addNet',
                                iconCls: 'fa fa-fw fa-exchange black',
                                disabled: !caps.vms['VM.Config.Network'],
                                handler: editorFactory('NetworkEdit'),
                            },
                            efidisk_menuitem,
                            {
                                text: gettext('TPM State'),
                                itemId: 'addTpmState',
                                hidden: isS390x,
                                iconCls: 'fa fa-fw fa-hdd-o black',
                                disabled: !caps.vms['VM.Config.Disk'],
                                handler: () =>
                                    editorFactory('TPMDiskEdit', {
                                        arch: PVE.qemu.Architecture.getGuestArchitecture(
                                            me.getObjectValue('arch'),
                                            nodename,
                                        ),
                                    })(),
                            },
                            {
                                text: gettext('USB Device'),
                                itemId: 'addUsb',
                                hidden: isS390x, // no USB on s390x
                                iconCls: 'fa fa-fw fa-usb black',
                                disabled:
                                    !caps.nodes['Sys.Console'] && !caps.mapping['Mapping.Use'],
                                handler: editorFactory('USBEdit'),
                            },
                            {
                                text: gettext('PCI Device'),
                                itemId: 'addPci',
                                hidden: isS390x, // no PCI passthrough on s390x
                                iconCls: 'pve-itype-icon-pci',
                                disabled:
                                    !caps.nodes['Sys.Console'] && !caps.mapping['Mapping.Use'],
                                handler: editorFactory('PCIEdit'),
                            },
                            {
                                text: gettext('Serial Port'),
                                itemId: 'addSerial',
                                iconCls: 'pve-itype-icon-serial',
                                disabled: !caps.vms['VM.Config.Options'],
                                handler: editorFactory('SerialEdit'),
                            },
                            {
                                text: gettext('3270 Terminal'),
                                itemId: 'addTerminal',
                                iconCls: 'fa fa-fw fa-terminal black',
                                // 3270 terminals are CCW devices of s390x VMs
                                hidden: !isS390x,
                                disabled: !caps.vms['VM.Config.HWType'],
                                handler: editorFactory('TerminalEdit'),
                            },
                            {
                                text: gettext('CloudInit Drive'),
                                itemId: 'addCloudinitDrive',
                                iconCls: 'fa fa-fw fa-cloud black',
                                disabled:
                                    !caps.vms['VM.Config.CDROM'] ||
                                    !caps.vms['VM.Config.Cloudinit'],
                                handler: editorFactory('CIDriveEdit'),
                            },
                            {
                                text: gettext('Audio Device'),
                                itemId: 'addAudio',
                                hidden: isS390x, // only PCI audio devices
                                iconCls: 'fa fa-fw fa-volume-up black',
                                disabled: !caps.vms['VM.Config.HWType'],
                                handler: editorFactory('AudioEdit'),
                            },
                            {
                                text: gettext('VirtIO RNG'),
                                itemId: 'addRng',
                                iconCls: 'pve-itype-icon-die',
                                disabled:
                                    !caps.vms['VM.Config.HWType'] && !caps.mapping['Mapping.Use'],
                                handler: editorFactory('RNGEdit'),
                            },
                            {
                                text: gettext('Virtiofs'),
                                itemId: 'addVirtiofs',
                                hidden: isS390x, // vhost-user-fs-pci only
                                iconCls: 'fa fa-folder',
                                disabled: !caps.nodes['Sys.Console'],
                                handler: editorFactory('VirtiofsEdit'),
                            },
                            {
                                text: gettext('Shared Folder'),
                                itemId: 'addSharedFolder',
                                iconCls: 'fa fa-fw fa-folder black',
                                // SCLP file access, an interface of s390x VMs
                                hidden: !isS390x,
                                disabled: !caps.vms['VM.Config.Disk'],
                                handler: editorFactory('SharedFolderEdit'),
                            },
                        ],
                    }),
                },
                remove_btn,
                edit_btn,
                diskaction_btn,
                revert_btn,
                tape_btn,
                '->',
                {
                    xtype: 'tbtext',
                    itemId: 's390xPendingHint',
                    hidden: true,
                    html:
                        '<i class="fa fa-info-circle"></i> ' +
                        gettext(
                            'Pending changes apply at the next VM start. Only VirtIO disks and network devices can be hot-plugged on IBM Z.',
                        ),
                },
            ],
            rows: rows,
            sorterFn: sorterFn,
            listeners: {
                itemdblclick: run_editor,
                selectionchange: set_button_status,
            },
        });

        me.callParent();

        me.on('activate', me.rstore.startUpdate, me.rstore);
        me.on('destroy', me.rstore.stopUpdate, me.rstore);

        me.mon(me.getStore(), 'datachanged', set_button_status, me);

        if (isS390x) {
            // the state of the tape drives of a running VM: the guest can unload a tape
            me.mon(me.rstore, 'load', function () {
                let hasTapes = me.rstore.getData().items.some(({ id }) => id.match(/^tape\d+$/));
                if (!hasTapes || !me.pveSelNode.data.running) {
                    if (Object.keys(tapeStatus).length) {
                        tapeStatus = {};
                        me.getView().refresh();
                    }
                    return;
                }
                Proxmox.Utils.API2Request({
                    url: `/nodes/${nodename}/qemu/${vmid}/status/current`,
                    method: 'GET',
                    success: ({ result }) => {
                        let tapes = result.data?.tapes ?? {};
                        if (me.isDestroyed || Ext.encode(tapes) === Ext.encode(tapeStatus)) {
                            return;
                        }
                        tapeStatus = tapes;
                        me.getView().refresh();
                        set_button_status();
                    },
                });
            });

            // OS type rule: only mainframe OSes have the integrated 3270 console
            me.mon(me.rstore, 'load', function () {
                let ostype = me.getObjectValue('ostype', undefined, true);
                let visible = !PVE.qemu.Architecture.isS390xLinux(ostype);
                if (rows[sclp3270ModelKey].visible !== visible) {
                    rows[sclp3270ModelKey].visible = visible;
                    // apply the row filter again (store.filter() without a filter does not)
                    let filters = me.getStore().getFilters();
                    let rowFilters = filters.getRange();
                    filters.removeAll();
                    filters.add(rowFilters);
                }
            });
        }

        me.mon(me.getStore(), 'datachanged', function () {
            if (!me.pendingVolid) {
                return;
            }
            let volid = me.pendingVolid;
            delete me.pendingVolid;
            let index = me
                .getStore()
                .findBy(
                    (r) =>
                        typeof r.data.value === 'string' && r.data.value.split(',', 1)[0] === volid,
                );
            if (index >= 0) {
                me.getSelectionModel().select(index);
            }
        });
    },
});
