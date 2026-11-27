Ext.define('PVE.qemu.NetworkInputPanel', {
    extend: 'Proxmox.panel.InputPanel',
    alias: 'widget.pveQemuNetworkInputPanel',
    onlineHelp: 'qm_network_device',

    insideWizard: false,

    onGetValues: function (values) {
        var me = this;

        // s390x: the kind 'iucv' stands for the two IUCV models, chosen by the IUCV type
        let model = values.model === 'iucv' ? values.iucvtype : values.model;
        me.network.model = model;
        if (values.nonetwork) {
            return {};
        } else {
            me.network.bridge = values.bridge;
            me.network.tag = values.tag;
            me.network.firewall = values.firewall;
        }
        me.network.macaddr = values.macaddr;
        me.network.disconnect = values.disconnect;
        me.network.queues = values.queues;
        me.network.mtu = values.mtu;
        // the device number of a qeth adapter on s390x
        if (model === 'qeth' && values.devno) {
            me.network.devno = values.devno;
        } else {
            delete me.network.devno;
        }

        if (values.rate) {
            me.network.rate = values.rate;
        } else {
            delete me.network.rate;
        }

        // the properties of the IUCV type (the fields of the other kinds are disabled)
        for (const key of PVE.Parser.qemuNetworkIucvKeys) {
            delete me.network[key];
            let value = values[key];
            if (value === undefined || value === null || value === '') {
                continue;
            }
            if (key === 'iucv-dns') {
                me.network[key] = PVE.qemu.NetworkInputPanel.splitList(value).join(';');
            } else {
                me.network[key] = value;
            }
        }

        var params = {};

        params[me.confid] = PVE.Parser.printQemuNetwork(me.network);

        return params;
    },

    statics: {
        isIucvModel: (model) => model === 'iucv-net' || model === 'iucv-tcpip',

        // the most name servers of an IUCV TCP/IP device
        maxIucvDns: 3,

        // a list entered with spaces, commas or semicolons between its entries
        splitList: function (value) {
            return (value ?? '').split(/[\s,;]+/).filter((entry) => entry !== '');
        },

        ipv4ToNumber: function (ip) {
            return ip.split('.').reduce((res, octet) => res * 256 + Number(octet), 0);
        },

        // an IPv4 address with prefix length: the address, its subnet and broadcast address as
        // numbers; undefined if it is none
        parseIpv4Cidr: function (value) {
            let match = /^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/.exec(value ?? '');
            if (!match || !Proxmox.Utils.IP4_match.test(match[1]) || Number(match[2]) > 32) {
                return undefined;
            }
            let prefix = Number(match[2]);
            let addr = PVE.qemu.NetworkInputPanel.ipv4ToNumber(match[1]);
            let size = 2 ** (32 - prefix);
            let network = addr - (addr % size);
            return { addr, prefix, network, broadcast: network + size - 1 };
        },

        // the address of an IUCV TCP/IP device is a host on its subnet
        validateIucvIp: function (value) {
            let cidr = PVE.qemu.NetworkInputPanel.parseIpv4Cidr(value);
            if (!cidr || cidr.prefix >= 31) {
                return true; // the vtype reports malformed ones
            }
            if (cidr.addr === cidr.network) {
                return gettext('This is the network address of the subnet');
            }
            if (cidr.addr === cidr.broadcast) {
                return gettext('This is the broadcast address of the subnet');
            }
            return true;
        },

        // the gateway is in the guest's subnet and not the guest's address
        validateIucvGateway: function (value, ipValue) {
            let cidr = PVE.qemu.NetworkInputPanel.parseIpv4Cidr(ipValue);
            if (!value || !cidr || !Proxmox.Utils.IP4_match.test(value)) {
                return true; // the vtype and the address field report those
            }
            let gw = PVE.qemu.NetworkInputPanel.ipv4ToNumber(value);
            if (gw === cidr.addr) {
                return gettext('The gateway is the address of the guest');
            }
            if (gw < cidr.network || gw > cidr.broadcast) {
                return gettext("The gateway is not in the guest's subnet");
            }
            return true;
        },

        // 1 to 3 IPv4 addresses
        validateIucvDns: function (value) {
            let list = PVE.qemu.NetworkInputPanel.splitList(value);
            let max = PVE.qemu.NetworkInputPanel.maxIucvDns;
            if (list.length > max) {
                return Ext.String.format(gettext('At most {0} name servers'), max);
            }
            for (const entry of list) {
                if (!Proxmox.Utils.IP4_match.test(entry)) {
                    return Ext.String.format(gettext("'{0}' is not an IPv4 address"), entry);
                }
            }
            return true;
        },
    },

    viewModel: {
        data: {
            networkModel: undefined,
            iucvType: 'iucv-net',
            mtu: '',
            noNetwork: false,
        },
        formulas: {
            isVirtio: (get) => get('networkModel') === 'virtio',
            isQeth: (get) => get('networkModel') === 'qeth',
            // s390x: the IUCV types, raw IP point-to-point (netiucv) and IUCV TCP/IP
            isIucv: (get) => get('networkModel') === 'iucv',
            isIucvNet: (get) => get('isIucv') && get('iucvType') === 'iucv-net',
            isIucvTcpip: (get) => get('isIucv') && get('iucvType') === 'iucv-tcpip',
            noModel: (get) => get('noNetwork'),
            hideMtu: (get) => get('isQeth'),
            noMtu: (get) => get('noNetwork') || !(get('isVirtio') || get('isIucv')),
            mtuEmptyText: (get) => (get('isIucv') ? '1500' : gettext('Same as bridge')),
            hideQueues: (get) => get('isQeth') || get('isIucv'),
            noQueues: (get) => get('noNetwork') || get('hideQueues'),
            noDevno: (get) => get('noNetwork') || !get('isQeth'),
            noIucv: (get) => get('noNetwork') || !get('isIucv'),
            noIucvTcpip: (get) => get('noNetwork') || !get('isIucvTcpip'),
            iucvGwEmptyText: (get) => (get('isIucvTcpip') ? '' : gettext('none')),
            showMtuHint: (get) => get('mtu') === 1,
        },
    },

    setNetwork: function (confid, data) {
        var me = this;

        me.confid = confid;
        me.down('pveCcwDevnoField[name=devno]').setConfId(confid);

        if (data) {
            data.networkmode = data.bridge ? 'bridge' : 'nat';
        } else {
            data = {};
            data.networkmode = 'bridge';
        }
        me.network = data;

        let values = { ...me.network };
        if (PVE.qemu.NetworkInputPanel.isIucvModel(values.model)) {
            values.iucvtype = values.model;
            values.model = 'iucv';
            let dns = PVE.qemu.NetworkInputPanel.splitList(values['iucv-dns']);
            values['iucv-dns'] = dns.join(' ');
        }
        me.setValues(values);
    },

    setNodename: function (nodename) {
        var me = this;

        me.bridgesel.setNodename(nodename);
    },

    // The NIC models depend on the architecture, and on s390x on the OS type too.
    setArch: function (arch) {
        let me = this;
        me.arch = arch;
        me.updateModels();
    },

    setOstype: function (ostype) {
        let me = this;
        me.ostype = ostype;
        me.updateModels();
    },

    updateModels: function () {
        let me = this;
        let selector = me.down('pveNetworkCardSelector');
        let configured = PVE.qemu.NetworkInputPanel.isIucvModel(me.configuredModel)
            ? 'iucv'
            : me.configuredModel;
        selector.setArchitecture(me.arch, me.ostype, configured);
        // the selector may change its value before its binding is set up (creation wizard)
        me.getViewModel().set('networkModel', selector.getValue());
    },

    // The VM whose CCW device numbers the device number field of qeth adapters checks for the
    // next free one, which does not need to exist yet.
    setVMConfig: function (nodename, vmid) {
        let me = this;
        me.down('pveCcwDevnoField[name=devno]').setVMConfig(nodename, vmid);
    },

    initComponent: function () {
        var me = this;

        me.network = {};
        me.confid = 'net0';

        // s390x nodes run s390x VMs only: the kind of network device comes first there, its
        // fields depend on it
        let s390x =
            !!me.nodename && PVE.qemu.Architecture.getNodeArchitecture(me.nodename) === 's390x';

        me.column1 = [];
        me.column2 = [];

        let iucvValue = (name) => me.down(`field[name=${name}]`)?.getValue();
        let validateField = (name) => me.down(`field[name=${name}]`)?.validate();

        me.bridgesel = Ext.create('PVE.form.BridgeSelector', {
            name: 'bridge',
            fieldLabel: gettext('Bridge'),
            nodename: me.nodename,
            autoSelect: true,
            allowBlank: false,
            bind: {
                disabled: '{noNetwork}',
            },
        });

        let modelField = {
            xtype: 'pveNetworkCardSelector',
            name: 'model',
            fieldLabel: s390x ? gettext('Kind') : gettext('Model'),
            bind: {
                value: '{networkModel}',
                disabled: '{noModel}',
            },
            value: PVE.qemu.OSDefaults.getDefaults().networkCard,
            allowBlank: false,
        };

        // s390x IUCV: raw IP point-to-point as Linux uses it (netiucv), or IUCV TCP/IP, the
        // socket interface of a TCP/IP service machine with its address on the bridge
        let iucvTypeField = {
            xtype: 'proxmoxKVComboBox',
            name: 'iucvtype',
            fieldLabel: gettext('IUCV type'),
            comboItems: [
                ['iucv-net', gettext('Raw IP point-to-point (netiucv, as Linux uses)')],
                ['iucv-tcpip', gettext('IUCV TCP/IP')],
            ],
            value: 'iucv-net',
            allowBlank: false,
            deleteEmpty: false,
            hidden: true,
            disabled: true,
            bind: {
                value: '{iucvType}',
                hidden: '{!isIucv}',
                disabled: '{noIucv}',
            },
            listeners: {
                change: () => {
                    validateField('iucv-ip');
                    validateField('iucv-gw');
                },
            },
        };

        me.column1 = [
            me.bridgesel,
            {
                xtype: 'pveVlanField',
                name: 'tag',
                value: '',
                bind: {
                    disabled: '{noNetwork}',
                },
            },
            {
                xtype: 'proxmoxcheckbox',
                fieldLabel: gettext('Firewall'),
                name: 'firewall',
                checked: me.insideWizard || me.isCreate,
                bind: {
                    disabled: '{noNetwork}',
                },
            },
            // s390x IUCV: the guest's end of the IUCV path
            {
                xtype: 'proxmoxtextfield',
                name: 'iucv-peer',
                fieldLabel: gettext('Peer user ID'),
                emptyText: 'TCPIP',
                regex: /^[A-Za-z0-9@#$]{1,8}$/,
                regexText: gettext('1 to 8 letters, digits, @, # or $'),
                allowBlank: true,
                deleteEmpty: false,
                hidden: true,
                disabled: true,
                bind: {
                    hidden: '{!isIucv}',
                    disabled: '{noIucv}',
                },
                autoEl: {
                    tag: 'div',
                    'data-qtip': gettext(
                        'The user ID the guest connects to over IUCV, as configured in the guest',
                    ),
                },
            },
        ];

        me.advancedColumn1 = [
            {
                xtype: 'proxmoxcheckbox',
                fieldLabel: gettext('Disconnect'),
                name: 'disconnect',
                bind: {
                    disabled: '{noNetwork}',
                },
            },
            {
                xtype: 'proxmoxintegerfield',
                name: 'mtu',
                fieldLabel: 'MTU',
                bind: {
                    disabled: '{noMtu}',
                    hidden: '{hideMtu}',
                    value: '{mtu}',
                    emptyText: '{mtuEmptyText}',
                },
                emptyText: gettext('Same as bridge'),
                minValue: 1,
                maxValue: 65520,
                allowBlank: true,
                validator: (val) =>
                    val === '' || val >= 576 || val === '1'
                        ? true
                        : gettext(
                              'MTU needs to be >= 576 or 1 to inherit the MTU from the underlying bridge.',
                          ),
            },
        ];

        if (me.insideWizard) {
            me.column1.unshift({
                xtype: 'checkbox',
                name: 'nonetwork',
                inputValue: 'none',
                boxLabel: gettext('No network device'),
                listeners: {
                    change: function (cb, value) {
                        // the fields bind their disabled state to it
                        me.getViewModel().set('noNetwork', value);
                        me.getViewModel().notify();
                        me.down('field[name=bridge]').validate();
                    },
                },
            });
            me.column2.unshift({
                xtype: 'displayfield',
            });
        }

        if (s390x) {
            me.column1.splice(me.insideWizard ? 1 : 0, 0, modelField, iucvTypeField);
        } else {
            me.column2.push(modelField);
        }

        me.column2.push(
            {
                // a qeth adapter uses three consecutive device numbers starting with this one
                xtype: 'pveCcwDevnoField',
                name: 'devno',
                kind: 'qeth',
                count: 3,
                confid: me.confid,
                nodename: me.nodename,
                hidden: true,
                disabled: true,
                bind: {
                    hidden: '{!isQeth}',
                    disabled: '{noDevno}',
                },
                listeners: {
                    change: function (field, value) {
                        let devnos = PVE.form.CcwDevnoField.expand(value, 3);
                        let range = devnos.length === 3 ? `${devnos[0]}-${devnos[2]}` : '';
                        field.up('inputpanel').down('#qethDevnos').setValue(range);
                    },
                },
            },
            {
                // the read, write and data devices of the adapter, from the address
                xtype: 'displayfield',
                itemId: 'qethDevnos',
                fieldLabel: gettext('Devices'),
                submitValue: false,
                hidden: true,
                bind: {
                    hidden: '{!isQeth}',
                },
                autoEl: {
                    tag: 'div',
                    'data-qtip': gettext(
                        'A qeth adapter has three devices at consecutive addresses: read, write and data',
                    ),
                },
            },
            {
                xtype: 'textfield',
                name: 'macaddr',
                fieldLabel: gettext('MAC address'),
                vtype: 'MacAddress',
                allowBlank: true,
                emptyText: 'auto',
                bind: {
                    disabled: '{noNetwork}',
                },
            },
            // s390x IUCV: the IP configuration of the guest, required for IUCV TCP/IP
            {
                xtype: 'proxmoxtextfield',
                name: 'iucv-ip',
                fieldLabel: gettext('IPv4/CIDR'),
                vtype: 'IPCIDRAddress',
                emptyText: '192.0.2.20/24',
                allowBlank: false,
                deleteEmpty: false,
                hidden: true,
                disabled: true,
                bind: {
                    hidden: '{!isIucv}',
                    disabled: '{noIucv}',
                },
                validator: (value) =>
                    iucvValue('iucvtype') === 'iucv-tcpip'
                        ? PVE.qemu.NetworkInputPanel.validateIucvIp(value)
                        : true,
                listeners: {
                    change: () => validateField('iucv-gw'),
                },
                autoEl: {
                    tag: 'div',
                    'data-qtip': gettext("The guest's IPv4 address with its prefix length"),
                },
            },
            {
                xtype: 'proxmoxtextfield',
                name: 'iucv-gw',
                fieldLabel: gettext('Gateway (IPv4)'),
                vtype: 'IPAddress',
                emptyText: gettext('none'),
                allowBlank: true,
                deleteEmpty: false,
                hidden: true,
                disabled: true,
                bind: {
                    hidden: '{!isIucv}',
                    disabled: '{noIucv}',
                    allowBlank: '{!isIucvTcpip}',
                    emptyText: '{iucvGwEmptyText}',
                },
                validator: (value) =>
                    PVE.qemu.NetworkInputPanel.validateIucvGateway(value, iucvValue('iucv-ip')),
            },
            {
                xtype: 'proxmoxtextfield',
                name: 'iucv-dns',
                fieldLabel: gettext('DNS servers'),
                emptyText: '192.0.2.53 198.51.100.53',
                validator: (value) => PVE.qemu.NetworkInputPanel.validateIucvDns(value),
                allowBlank: false,
                deleteEmpty: false,
                hidden: true,
                disabled: true,
                bind: {
                    hidden: '{!isIucvTcpip}',
                    disabled: '{noIucvTcpip}',
                },
                autoEl: {
                    tag: 'div',
                    'data-qtip': gettext(
                        "Up to 3 IPv4 addresses, separated by spaces. The guest's resolver configuration must name the same servers.",
                    ),
                },
            },
            {
                xtype: 'proxmoxtextfield',
                name: 'iucv-hostname',
                fieldLabel: gettext('Host name'),
                regex: /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/,
                regexText: gettext('A host name without the domain'),
                allowBlank: false,
                deleteEmpty: false,
                hidden: true,
                disabled: true,
                bind: {
                    hidden: '{!isIucvTcpip}',
                    disabled: '{noIucvTcpip}',
                },
            },
            {
                xtype: 'proxmoxtextfield',
                name: 'iucv-domain',
                fieldLabel: gettext('DNS domain'),
                vtype: 'DnsName',
                emptyText: 'example.com',
                allowBlank: false,
                deleteEmpty: false,
                hidden: true,
                disabled: true,
                bind: {
                    hidden: '{!isIucvTcpip}',
                    disabled: '{noIucvTcpip}',
                },
            },
        );
        me.advancedColumn2 = [
            {
                xtype: 'numberfield',
                name: 'rate',
                fieldLabel: gettext('Rate limit') + ' (MB/s)',
                minValue: 0,
                maxValue: 10 * 1024,
                value: '',
                emptyText: 'unlimited',
                allowBlank: true,
                bind: {
                    disabled: '{noNetwork}',
                },
            },
            {
                xtype: 'proxmoxintegerfield',
                name: 'queues',
                fieldLabel: 'Multiqueue',
                bind: {
                    // qeth adapters and the IUCV kinds have no multiqueue
                    disabled: '{noQueues}',
                    hidden: '{hideQueues}',
                },
                minValue: 1,
                maxValue: 64,
                value: '',
                allowBlank: true,
            },
        ];
        me.columnB = [
            {
                xtype: 'displayfield',
                userCls: 'pmx-hint',
                value: gettext(
                    'Raw IP point-to-point: the guest runs with the z/VM personality and reaches the peer user ID over IUCV; the hypervisor connects the link to the bridge.',
                ),
                hidden: true,
                bind: {
                    hidden: '{!isIucvNet}',
                },
            },
            {
                xtype: 'displayfield',
                userCls: 'pmx-hint',
                value: gettext(
                    'IUCV TCP/IP: the hypervisor runs a TCP/IP stack for the guest on the bridge. It owns the address configured here, like a host on that network. One per VM.',
                ),
                hidden: true,
                bind: {
                    hidden: '{!isIucvTcpip}',
                },
            },
        ];
        me.advancedColumnB = [
            {
                xtype: 'displayfield',
                userCls: 'pmx-hint',
                value: gettext(
                    "Use the special value '1' to inherit the MTU value from the underlying bridge",
                ),
                bind: {
                    hidden: '{!showMtuHint}',
                },
            },
        ];

        me.callParent();
    },
});

Ext.define('PVE.qemu.NetworkEdit', {
    extend: 'Proxmox.window.Edit',

    isAdd: true,

    initComponent: function () {
        var me = this;

        var nodename = me.pveSelNode.data.node;
        if (!nodename) {
            throw 'no node name specified';
        }

        me.isCreate = !me.confid;

        var ipanel = Ext.create('PVE.qemu.NetworkInputPanel', {
            confid: me.confid,
            nodename: nodename,
            isCreate: me.isCreate,
        });
        let vmid = me.pveSelNode.data.vmid;

        Ext.applyIf(me, {
            subject: gettext('Network Device'),
            items: ipanel,
        });

        me.callParent();

        me.load({
            success: function (response, options) {
                var i, confid;
                me.vmconfig = response.result.data;
                let arch = PVE.qemu.Architecture.getGuestArchitecture(me.vmconfig.arch, nodename);
                ipanel.ostype = me.vmconfig.ostype;
                if (!me.isCreate) {
                    let value = me.vmconfig[me.confid];
                    let network = PVE.Parser.parseQemuNetwork(me.confid, value);
                    if (!network) {
                        Ext.Msg.alert(gettext('Error'), 'Unable to parse network options');
                        me.close();
                        return;
                    }
                    ipanel.configuredModel = network.model;
                    ipanel.setNetwork(me.confid, network);
                    ipanel.setArch(arch);
                    ipanel.setVMConfig(nodename, vmid);
                } else {
                    for (i = 0; i < 100; i++) {
                        confid = 'net' + i.toString();
                        if (!Ext.isDefined(me.vmconfig[confid])) {
                            me.confid = confid;
                            break;
                        }
                    }

                    let ostype = me.vmconfig.ostype;
                    let defaults = PVE.qemu.OSDefaults.getDefaults(ostype, arch);
                    let data = {
                        model: defaults.networkCard,
                    };

                    ipanel.setArch(arch);
                    ipanel.setNetwork(me.confid, data);
                    ipanel.setVMConfig(nodename, vmid);
                }
            },
        });
    },
});
