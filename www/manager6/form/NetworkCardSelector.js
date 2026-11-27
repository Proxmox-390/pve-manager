Ext.define('PVE.form.NetworkCardSelector', {
    extend: 'Proxmox.form.KVComboBox',
    alias: 'widget.pveNetworkCardSelector',
    comboItems: [
        ['e1000', 'Intel E1000'],
        ['e1000e', 'Intel E1000E'],
        ['virtio', 'VirtIO (' + gettext('paravirtualized') + ')'],
        ['rtl8139', 'Realtek RTL8139'],
        ['vmxnet3', 'VMware vmxnet3'],
    ],

    // On s390x, there are qeth adapters (OSA-Express) for all operating systems, and VirtIO for
    // Linux guests only: an OS-type rule (mainframe operating systems have no VirtIO drivers).
    // IUCV comes last, provided by the hypervisor: 'iucv' stands for its two types (models), raw
    // IP point-to-point as Linux uses it (iucv-net) and IUCV TCP/IP (iucv-tcpip), which the
    // network device editor asks for separately.
    // 'configured' is the model of an existing NIC, which is kept selectable.
    setArchitecture: function (arch, ostype, configured) {
        let me = this;

        let items =
            me.initialConfig.comboItems ?? PVE.form.NetworkCardSelector.prototype.comboItems;
        if (arch === 's390x') {
            items = [['qeth', 'qeth (OSA-Express)']];
            if (PVE.qemu.Architecture.hasS390xVirtioDrivers(ostype)) {
                items.push(['virtio', 'VirtIO (' + gettext('paravirtualized') + ')']);
            }
            items.push(['iucv', 'IUCV']);
            if (configured && !items.find(([key]) => key === configured)) {
                items.push([configured, configured]);
            }
        }
        let value = me.getValue();
        me.getStore().setData(items.map(([key, text]) => ({ key, value: text })));
        if (!items.find(([key]) => key === value)) {
            me.setValue(items[0][0]);
        } else {
            // a value set before its model was in the list was published as null, publish it
            // again for the bindings to the model
            me.publishState('value', value);
        }
    },
});
