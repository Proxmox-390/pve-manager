// IUCV of an s390x VM ('iucv'): what the IUCV instruction does without IUCV network devices, and
// the user ID of the VM. The IUCV services themselves are network devices (hardware view). It
// applies at the next start.
Ext.define('PVE.qemu.IucvInputPanel', {
    extend: 'Proxmox.panel.InputPanel',
    alias: 'widget.pveQemuIucvInputPanel',

    onGetValues: function (values) {
        let iucv = {};
        if (values.mode && values.mode !== 'none') {
            iucv.mode = values.mode;
        }
        if (values.userid) {
            iucv.userid = values.userid.toUpperCase();
        }
        if (!iucv.mode && !iucv.userid) {
            return { delete: 'iucv' };
        }
        return { iucv: PVE.Parser.printPropertyString(iucv, 'mode') };
    },

    setVMConfig: function (vmconfig) {
        let me = this;

        let iucv = PVE.Parser.parsePropertyString(vmconfig.iucv ?? '', 'mode');
        me.up('window').setValues({
            mode: iucv.mode ?? 'none',
            userid: iucv.userid ?? '',
        });
    },

    items: [
        {
            xtype: 'proxmoxKVComboBox',
            name: 'mode',
            fieldLabel: gettext('IUCV instruction'),
            deleteEmpty: false,
            value: 'none',
            comboItems: [
                ['none', `${Proxmox.Utils.defaultText} (${gettext('only with IUCV devices')})`],
                ['unavailable', gettext('Not available (condition code 3)')],
                ['full', gettext('Always available')],
            ],
        },
        {
            xtype: 'proxmoxtextfield',
            name: 'userid',
            fieldLabel: gettext('User ID of the VM'),
            emptyText: 'GUEST',
            regex: /^[A-Za-z0-9@#$]{1,8}$/,
            regexText: gettext('1 to 8 letters, digits, @, # or $'),
            allowBlank: true,
            deleteEmpty: false,
        },
        {
            xtype: 'displayfield',
            userCls: 'pmx-hint',
            value: gettext(
                "Without IUCV network devices, the IUCV instruction is an operation exception, as on a machine without a hypervisor. Some operating systems need 'Not available', which cannot be combined with IUCV network devices. Applies at the next start.",
            ),
        },
    ],
});

Ext.define('PVE.qemu.IucvEdit', {
    extend: 'Proxmox.window.Edit',

    subject: 'IUCV',
    width: 480,

    items: [
        {
            xtype: 'pveQemuIucvInputPanel',
            itemId: 'inputpanel',
        },
    ],

    statics: {
        render: function (value) {
            let iucv = PVE.Parser.parsePropertyString(value ?? '', 'mode');
            let text = {
                unavailable: gettext('Not available'),
                full: gettext('Always available'),
            }[iucv.mode];
            text ??= `${Proxmox.Utils.defaultText} (${gettext('only with IUCV devices')})`;
            if (iucv.userid) {
                text += `, ${gettext('user ID')} ${iucv.userid.toUpperCase()}`;
            }
            return Ext.htmlEncode(text);
        },
    },

    initComponent: function () {
        let me = this;
        me.callParent();
        me.load({
            success: ({ result }) => me.down('#inputpanel').setVMConfig(result.data),
        });
    },
});
